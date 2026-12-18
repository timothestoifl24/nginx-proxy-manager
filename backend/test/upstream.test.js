import assert from "node:assert/strict";
import fs from "node:fs";
import { describe, it } from "node:test";
import {
	normalizeUpstreamServers,
	prepareUpstreamServers,
	upstreamName,
	upstreamTemplateData,
	validateUpstream,
} from "../lib/upstream.js";
import utils from "../lib/utils.js";

const readTemplate = (name) => fs.readFileSync(new URL(`../templates/${name}`, import.meta.url), "utf8");

const renderUpstream = (upstream, hasResolver = true) =>
	utils.getRenderEngine().parseAndRender(readTemplate("upstream.conf"), upstreamTemplateData(upstream, hasResolver));

const renderProxyHost = (overrides) =>
	utils.getRenderEngine().parseAndRender(readTemplate("proxy_host.conf"), {
		enabled: true,
		id: 3,
		domain_names: ["example.com"],
		forward_scheme: "http",
		forward_host: "backend",
		forward_port: 8080,
		certificate_id: 0,
		locations: "",
		advanced_config: "",
		use_default_location: true,
		ipv6: true,
		upstream_id: 0,
		upstream_name: "",
		...overrides,
	});

const server = (o = {}) => ({ host: "10.0.0.1", port: 8080, ...o });

describe("normalizeUpstreamServers", () => {
	it("fills in the optional fields", () => {
		assert.deepEqual(normalizeUpstreamServers([server()]), [
			{ host: "10.0.0.1", port: 8080, weight: 1, max_fails: 1, fail_timeout: "30s", backup: false, down: false },
		]);
	});

	it("keeps given values and treats null as missing", () => {
		const [s] = normalizeUpstreamServers([server({ weight: 5, max_fails: null })]);
		assert.equal(s.weight, 5);
		assert.equal(s.max_fails, 1);
	});

	it("returns an empty list for anything that isn't an array", () => {
		assert.deepEqual(normalizeUpstreamServers(null), []);
		assert.deepEqual(normalizeUpstreamServers(undefined), []);
	});
});

describe("validateUpstream", () => {
	it("accepts a normal upstream", () => {
		assert.equal(validateUpstream({ lb_method: "round_robin", servers: [server(), server({ port: 8081 })] }), null);
	});

	it("needs at least one server", () => {
		assert.match(validateUpstream({ lb_method: "round_robin", servers: [] }), /at least one server/);
	});

	it("needs a server that is not a backup", () => {
		assert.match(
			validateUpstream({ lb_method: "least_conn", servers: [server({ backup: true })] }),
			/not a backup/,
		);
	});

	it("refuses backup servers with ip_hash", () => {
		assert.match(
			validateUpstream({ lb_method: "ip_hash", servers: [server(), server({ port: 9, backup: true })] }),
			/ip_hash/,
		);
	});

	it("refuses the same server twice, ignoring case and IPv6 brackets", () => {
		assert.match(
			validateUpstream({ lb_method: "round_robin", servers: [server({ host: "App" }), server({ host: "app" })] }),
			/more than once/,
		);
		assert.match(
			validateUpstream({
				lb_method: "round_robin",
				servers: [server({ host: "::1" }), server({ host: "[::1]" })],
			}),
			/more than once/,
		);
	});

	it("refuses values that would break the nginx config", () => {
		assert.match(validateUpstream({ servers: [server({ host: "a;b" })] }), /host/);
		assert.match(validateUpstream({ servers: [server({ host: "a b" })] }), /host/);
		assert.match(validateUpstream({ servers: [server({ port: 0 })] }), /port/);
		assert.match(validateUpstream({ servers: [server({ fail_timeout: "30s;" })] }), /fail timeout/);
		assert.match(validateUpstream({ servers: [server({ weight: 1.5 })] }), /weight/);
	});
});

describe("prepareUpstreamServers", () => {
	it("brackets IPv6 addresses", () => {
		const [a, b] = prepareUpstreamServers([server({ host: "::1" }), server({ host: "[fd00::2]" })], true);
		assert.equal(a.host, "[::1]");
		assert.equal(b.host, "[fd00::2]");
	});

	it("resolves host names at run time only when there is a resolver", () => {
		assert.equal(prepareUpstreamServers([server({ host: "app" })], true)[0].resolve, true);
		assert.equal(prepareUpstreamServers([server({ host: "app" })], false)[0].resolve, false);
		assert.equal(prepareUpstreamServers([server()], true)[0].resolve, false);
	});
});

describe("upstream.conf", () => {
	it("renders an upstream block with every server", async () => {
		const config = await renderUpstream({
			id: 7,
			name: "App servers",
			lb_method: "least_conn",
			servers: [server(), server({ host: "app2", weight: 3 }), server({ host: "::1", backup: true, down: true })],
		});
		assert.match(config, /# Upstream: App servers/);
		assert.match(config, /upstream npm-upstream-7 \{/);
		assert.match(config, /zone npm-upstream-7 64k;/);
		assert.match(config, /^\s*least_conn;$/m);
		assert.match(config, /server 10\.0\.0\.1:8080 weight=1 max_fails=1 fail_timeout=30s;/);
		assert.match(config, /server app2:8080 weight=3 max_fails=1 fail_timeout=30s resolve;/);
		assert.match(config, /server \[::1\]:8080 weight=1 max_fails=1 fail_timeout=30s backup down;/);
	});

	it("adds no method directive for round robin", async () => {
		const config = await renderUpstream({ id: 1, name: "x", lb_method: "round_robin", servers: [server()] });
		assert.doesNotMatch(config, /least_conn|ip_hash/);
	});

	it("keeps a line break in the name inside the comment", async () => {
		const config = await renderUpstream({ id: 1, name: "x\n}\nserver evil;", servers: [server()] });
		assert.doesNotMatch(config, /^server evil;/m);
		assert.match(config, /# Upstream: x \} server evil;/);
	});

	it("names the block after the upstream id", () => {
		assert.equal(upstreamName(12), "npm-upstream-12");
	});
});

describe("proxy_host.conf", () => {
	it("forwards to its own host and port without an upstream", async () => {
		const config = await renderProxyHost({});
		assert.match(config, /set \$server\s+"backend";/);
		assert.match(config, /set \$port\s+8080;/);
		assert.match(config, /include conf\.d\/include\/proxy\.conf;/);
		assert.doesNotMatch(config, /proxy-upstream\.conf/);
	});

	it("forwards to the upstream block when it has one", async () => {
		const config = await renderProxyHost({ upstream_id: 7, upstream_name: "npm-upstream-7" });
		assert.match(config, /set \$server\s+"npm-upstream-7";/);
		assert.doesNotMatch(config, /set \$port/);
		assert.match(config, /include conf\.d\/include\/proxy-upstream\.conf;/);
		assert.doesNotMatch(config, /include conf\.d\/include\/proxy\.conf;/);
	});
});
