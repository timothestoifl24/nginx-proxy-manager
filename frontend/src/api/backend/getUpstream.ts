import * as api from "./base";
import type { UpstreamExpansion } from "./expansions";
import type { Upstream } from "./models";

export async function getUpstream(id: number, expand?: UpstreamExpansion[], params = {}): Promise<Upstream> {
	return await api.get({
		url: `/nginx/upstreams/${id}`,
		params: {
			expand: expand?.join(","),
			...params,
		},
	});
}
