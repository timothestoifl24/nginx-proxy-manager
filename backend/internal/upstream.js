import fs from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import _ from "lodash";
import errs from "../lib/error.js";
import { normalizeUpstreamServers, upstreamTemplateData, validateUpstream } from "../lib/upstream.js";
import utils from "../lib/utils.js";
import { debug, nginx as logger } from "../logger.js";
import upstreamModel from "../models/upstream.js";
import internalAuditLog from "./audit-log.js";
import internalNginx from "./nginx.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const omissions = () => {
	return ["is_deleted"];
};

/**
 * Removes the error_log line that nginx -t always prints in docker, see internalNginx.configure
 *
 * @param   {Error}  err
 * @returns {String}
 */
const nginxErrorText = (err) => {
	return String(err?.message || err)
		.split("\n")
		.filter((line) => line.indexOf("/var/log/nginx/error.log") === -1)
		.join("\n");
};

const internalUpstream = {
	/**
	 * @param   {Integer}  id
	 * @returns {String}
	 */
	getFilename: (id) => {
		return `/data/nginx/upstream/${id}.conf`;
	},

	/**
	 * Writes the nginx config for an upstream
	 *
	 * @param   {Object}  upstream
	 * @returns {Promise}
	 */
	build: async (upstream) => {
		const template = fs.readFileSync(`${__dirname}/../templates/upstream.conf`, { encoding: "utf8" });
		const data = upstreamTemplateData(upstream, internalNginx.hasResolver());
		const configText = await utils.getRenderEngine().parseAndRender(template, data);
		const filename = internalUpstream.getFilename(upstream.id);
		fs.writeFileSync(filename, configText, { encoding: "utf8" });
		debug(logger, "Wrote config:", filename, configText);
	},

	/**
	 * Writes the config for an upstream and checks that nginx accepts it. When it doesn't, `rollback`
	 * runs and a ValidationError carries the nginx message.
	 *
	 * @param   {Object}    upstream
	 * @param   {Function}  rollback
	 * @returns {Promise}
	 */
	buildAndTest: async (upstream, rollback) => {
		// Make sure nginx is fine before blaming this upstream for a failure
		try {
			await internalNginx.test();
		} catch (err) {
			await rollback();
			throw new errs.ConfigurationError(`nginx config is already invalid: ${nginxErrorText(err)}`);
		}
		await internalUpstream.build(upstream);
		try {
			await internalNginx.test();
		} catch (err) {
			const message = nginxErrorText(err);
			debug(logger, "Nginx test failed:", message);
			await rollback();
			throw new errs.ValidationError(`nginx rejected the upstream config: ${message}`);
		}
	},

	/**
	 * @param   {Object}  data
	 * @returns {void}
	 */
	assertValid: (data) => {
		const problem = validateUpstream(data);
		if (problem) {
			throw new errs.ValidationError(problem);
		}
	},

	/**
	 * @param   {Access}  access
	 * @param   {Object}  data
	 * @returns {Promise}
	 */
	create: async (access, data) => {
		await access.can("upstreams:create", data);
		internalUpstream.assertValid(data);

		const row = await upstreamModel.query().insertAndFetch({
			name: data.name,
			lb_method: data.lb_method || "round_robin",
			servers: normalizeUpstreamServers(data.servers),
			meta: data.meta || {},
			owner_user_id: access.token.getUserId(1),
		});

		await internalUpstream.buildAndTest(row, async () => {
			internalNginx.deleteFile(internalUpstream.getFilename(row.id));
			await upstreamModel.query().deleteById(row.id);
		});
		await internalNginx.reload();

		await internalAuditLog.add(access, {
			action: "created",
			object_type: "upstream",
			object_id: row.id,
			meta: data,
		});

		return internalUpstream.get(access, { id: row.id, expand: ["owner"] });
	},

	/**
	 * @param  {Access}  access
	 * @param  {Object}  data
	 * @param  {Integer} data.id
	 * @return {Promise}
	 */
	update: async (access, data) => {
		await access.can("upstreams:update", data.id);
		const row = await internalUpstream.get(access, { id: data.id });
		if (row.id !== data.id) {
			// Sanity check that something crazy hasn't happened
			throw new errs.InternalValidationError(
				`Upstream could not be updated, IDs do not match: ${row.id} !== ${data.id}`,
			);
		}

		const patch = _.pick(data, ["name", "lb_method", "servers", "meta"]);
		if (patch.servers) {
			patch.servers = normalizeUpstreamServers(patch.servers);
		}
		const merged = { ...row, ...patch };
		internalUpstream.assertValid(merged);

		const filename = internalUpstream.getFilename(row.id);
		const previousConfig = fs.existsSync(filename) ? fs.readFileSync(filename, { encoding: "utf8" }) : null;

		await upstreamModel.query().where({ id: row.id }).patch(patch);
		await internalUpstream.buildAndTest(merged, async () => {
			if (previousConfig === null) {
				internalNginx.deleteFile(filename);
			} else {
				fs.writeFileSync(filename, previousConfig, { encoding: "utf8" });
			}
			await upstreamModel
				.query()
				.where({ id: row.id })
				.patch(_.pick(row, Object.keys(patch)));
		});

		// Hosts refer to the upstream by name, so a reload is all they need
		await internalNginx.reload();

		await internalAuditLog.add(access, {
			action: "updated",
			object_type: "upstream",
			object_id: row.id,
			meta: data,
		});

		return internalUpstream.get(access, { id: row.id, expand: ["owner"] });
	},

	/**
	 * @param  {Access}   access
	 * @param  {Object}   data
	 * @param  {Integer}  data.id
	 * @param  {Array}    [data.expand]
	 * @param  {Array}    [data.omit]
	 * @return {Promise}
	 */
	get: async (access, data) => {
		const thisData = data || {};
		const accessData = await access.can("upstreams:get", thisData.id);

		const query = upstreamModel
			.query()
			.select("upstream.*", upstreamModel.raw("COUNT(proxy_host.id) as proxy_host_count"))
			.leftJoin("proxy_host", function () {
				this.on("proxy_host.upstream_id", "=", "upstream.id").andOn("proxy_host.is_deleted", "=", 0);
			})
			.where("upstream.is_deleted", 0)
			.andWhere("upstream.id", thisData.id)
			.groupBy("upstream.id")
			.allowGraph("[owner,proxy_hosts]")
			.first();

		if (accessData.permission_visibility !== "all") {
			query.andWhere("upstream.owner_user_id", access.token.getUserId(1));
		}

		if (typeof thisData.expand !== "undefined" && thisData.expand !== null) {
			query.withGraphFetched(`[${thisData.expand.join(", ")}]`);
		}

		let row = await query.then(utils.omitRow(omissions()));
		if (!row?.id) {
			throw new errs.ItemNotFoundError(thisData.id);
		}
		if (typeof thisData.omit !== "undefined" && thisData.omit !== null) {
			row = _.omit(row, thisData.omit);
		}
		return row;
	},

	/**
	 * @param   {Access}  access
	 * @param   {Object}  data
	 * @param   {Integer} data.id
	 * @returns {Promise}
	 */
	delete: async (access, data) => {
		await access.can("upstreams:delete", data.id);
		const row = await internalUpstream.get(access, { id: data.id });

		// Unlike an access list, an upstream has no safe fallback: a host that loses it has nowhere to
		// forward to. Count every host, including ones the user can't see and disabled ones.
		if (row.proxy_host_count > 0) {
			throw new errs.ValidationError(
				`This upstream is used by ${row.proxy_host_count} proxy host(s), change them before deleting it`,
			);
		}

		await upstreamModel.query().where("id", row.id).patch({ is_deleted: 1 });
		internalNginx.deleteFile(internalUpstream.getFilename(row.id));
		await internalNginx.reload();

		await internalAuditLog.add(access, {
			action: "deleted",
			object_type: "upstream",
			object_id: row.id,
			meta: _.omit(row, omissions()),
		});
		return true;
	},

	/**
	 * All upstreams
	 *
	 * @param   {Access}  access
	 * @param   {Array}   [expand]
	 * @param   {String}  [searchQuery]
	 * @returns {Promise}
	 */
	getAll: async (access, expand, searchQuery) => {
		const accessData = await access.can("upstreams:list");

		const query = upstreamModel
			.query()
			.select("upstream.*", upstreamModel.raw("COUNT(proxy_host.id) as proxy_host_count"))
			.leftJoin("proxy_host", function () {
				this.on("proxy_host.upstream_id", "=", "upstream.id").andOn("proxy_host.is_deleted", "=", 0);
			})
			.where("upstream.is_deleted", 0)
			.groupBy("upstream.id")
			.allowGraph("[owner]")
			.orderBy("upstream.name", "ASC");

		if (accessData.permission_visibility !== "all") {
			query.andWhere("upstream.owner_user_id", access.token.getUserId(1));
		}

		if (typeof searchQuery === "string") {
			query.where(function () {
				this.where("upstream.name", "like", `%${searchQuery}%`);
			});
		}

		if (typeof expand !== "undefined" && expand !== null) {
			query.withGraphFetched(`[${expand.join(", ")}]`);
		}

		return query.then(utils.omitRows(omissions()));
	},

	/**
	 * Checks that a proxy host may forward to an upstream: it must exist and be visible to the user
	 *
	 * @param   {Access}   access
	 * @param   {Integer}  upstreamId
	 * @returns {Promise}
	 */
	assertUsable: async (access, upstreamId) => {
		if (!upstreamId) {
			return;
		}
		try {
			await internalUpstream.get(access, { id: upstreamId });
		} catch (err) {
			if (err instanceof errs.ItemNotFoundError) {
				throw new errs.ValidationError(`Upstream #${upstreamId} does not exist`);
			}
			throw err;
		}
	},

	/**
	 * Writes the config for every upstream. Used when regenerating all configs.
	 *
	 * @returns {Promise<Integer>}
	 */
	buildAll: async () => {
		const rows = await upstreamModel.query().where("is_deleted", 0);
		for (const row of rows) {
			await internalUpstream.build(row);
		}
		return rows.length;
	},
};

export default internalUpstream;
