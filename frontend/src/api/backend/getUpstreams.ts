import * as api from "./base";
import type { UpstreamExpansion } from "./expansions";
import type { Upstream } from "./models";

export async function getUpstreams(expand?: UpstreamExpansion[], params = {}): Promise<Upstream[]> {
	return await api.get({
		url: "/nginx/upstreams",
		params: {
			expand: expand?.join(","),
			...params,
		},
	});
}
