import * as api from "./base";
import type { Upstream } from "./models";

export async function createUpstream(item: Upstream): Promise<Upstream> {
	return await api.post({
		url: "/nginx/upstreams",
		data: item,
	});
}
