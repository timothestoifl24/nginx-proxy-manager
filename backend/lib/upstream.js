import net from "node:net";

/**
 * Load balancing methods an upstream can use. round_robin is nginx's default and needs no directive.
 */
export const LB_METHODS = ["round_robin", "least_conn", "ip_hash"];

/**
 * Methods that choose a server from the client, where nginx refuses "backup" servers
 */
const METHODS_WITHOUT_BACKUP = ["ip_hash"];

/**
 * A host name, an IPv4 address or an IPv6 address (optionally in brackets). No port or path.
 * Kept in step with schema/components/upstream-server-object.json.
 */
const SAFE_HOST =
	/^(?:[A-Za-z0-9_][A-Za-z0-9_.-]*|[0-9A-Fa-f.]*:[0-9A-Fa-f.]*:[0-9A-Fa-f:.]*|\[[0-9A-Fa-f.]*:[0-9A-Fa-f.]*:[0-9A-Fa-f:.]*\])$/;

/**
 * An nginx time such as "30s" or "1m"
 */
const SAFE_TIMEOUT = /^[0-9]+(?:ms|s|m|h|d)?$/;

/**
 * Defaults for the optional upstream server fields. They match the defaults in
 * schema/components/upstream-server-object.json, which the API validator doesn't apply.
 */
export const UPSTREAM_SERVER_DEFAULTS = {
	weight: 1,
	max_fails: 1,
	fail_timeout: "30s",
	backup: false,
	down: false,
};

/**
 * Name of the nginx upstream block for an upstream
 *
 * @param   {Integer}  id
 * @returns {String}
 */
export const upstreamName = (id) => `npm-upstream-${id}`;

/**
 * Fills in the optional fields that API clients may leave out
 *
 * @param   {Array|null|undefined}  servers
 * @returns {Array}
 */
export const normalizeUpstreamServers = (servers) => {
	if (!Array.isArray(servers)) {
		return [];
	}
	return servers.map((server) => {
		const normalized = { ...UPSTREAM_SERVER_DEFAULTS };
		for (const [key, value] of Object.entries(server || {})) {
			if (typeof value !== "undefined" && value !== null) {
				normalized[key] = value;
			}
		}
		return normalized;
	});
};

/**
 * Checks the rules the JSON schema can't express. Returns an error message, or null when valid.
 *
 * @param   {Object}  upstream
 * @param   {String}  upstream.lb_method
 * @param   {Array}   upstream.servers
 * @returns {String|null}
 */
export const validateUpstream = ({ lb_method, servers }) => {
	const normalized = normalizeUpstreamServers(servers);
	if (!normalized.length) {
		return "An upstream needs at least one server";
	}
	if (!normalized.some((server) => !server.backup)) {
		return "An upstream needs at least one server that is not a backup";
	}
	if (METHODS_WITHOUT_BACKUP.includes(lb_method) && normalized.some((server) => server.backup)) {
		return `Backup servers can't be used with the ${lb_method} method`;
	}
	const seen = new Set();
	for (const server of normalized) {
		// The schema checks these too. They are written into the nginx config, so check again here
		// for rows that didn't come through the API.
		if (!SAFE_HOST.test(String(server.host))) {
			return `The server host ${server.host} is not valid`;
		}
		if (!Number.isInteger(server.port) || server.port < 1 || server.port > 65535) {
			return `The server port ${server.port} is not valid`;
		}
		if (!Number.isInteger(server.weight) || server.weight < 1) {
			return `The server weight ${server.weight} is not valid`;
		}
		if (!Number.isInteger(server.max_fails) || server.max_fails < 0) {
			return `The server max fails ${server.max_fails} is not valid`;
		}
		if (!SAFE_TIMEOUT.test(String(server.fail_timeout))) {
			return `The server fail timeout ${server.fail_timeout} is not valid`;
		}
		const key = `${String(server.host)
			.replace(/^\[(.*)\]$/, "$1")
			.toLowerCase()}:${server.port}`;
		if (seen.has(key)) {
			return `The server ${server.host}:${server.port} is listed more than once`;
		}
		seen.add(key);
	}
	return null;
};

/**
 * Prepares upstream servers for the upstream template
 *
 * nginx resolves host names in an upstream block when it loads its config, so a single host name
 * that doesn't resolve (e.g. a stopped container) would stop nginx from starting and take every
 * host down. Host names get the "resolve" parameter instead, so nginx resolves them at run time
 * with the resolver from resolvers.conf. That needs a resolver, so it's skipped when none is set.
 *
 * @param   {Array}    servers
 * @param   {Boolean}  hasResolver
 * @returns {Array}
 */
export const prepareUpstreamServers = (servers, hasResolver) => {
	return normalizeUpstreamServers(servers).map((server) => {
		const host = String(server.host).replace(/^\[(.*)\]$/, "$1");
		const ipVersion = net.isIP(host);
		return {
			...server,
			// An IPv6 address needs brackets before nginx appends ":<port>"
			host: ipVersion === 6 ? `[${host}]` : host,
			resolve: ipVersion === 0 && hasResolver,
		};
	});
};

/**
 * The values the upstream template renders
 *
 * @param   {Object}   upstream
 * @param   {Boolean}  hasResolver
 * @returns {Object}
 */
export const upstreamTemplateData = (upstream, hasResolver) => {
	return {
		id: upstream.id,
		// The name is only used in a comment, so a line break must not end that comment early
		name: String(upstream.name).replace(/\p{Cc}/gu, " "),
		upstream_name: upstreamName(upstream.id),
		lb_method: LB_METHODS.includes(upstream.lb_method) ? upstream.lb_method : "round_robin",
		servers: prepareUpstreamServers(upstream.servers, hasResolver),
	};
};
