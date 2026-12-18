import * as api from "./base";
import type { Upstream } from "./models";

export async function updateUpstream(item: Upstream): Promise<Upstream> {
	// Remove readonly fields
	const { id, createdOn: _, modifiedOn: __, ownerUserId: ___, proxyHostCount: ____, owner: _____, ...data } = item;

	return await api.put({
		url: `/nginx/upstreams/${id}`,
		data: data,
	});
}
