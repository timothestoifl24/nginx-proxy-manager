import { useQuery } from "@tanstack/react-query";
import { getUpstreams, type Upstream, type UpstreamExpansion } from "src/api/backend";

const fetchUpstreams = (expand?: UpstreamExpansion[]) => {
	return getUpstreams(expand);
};

const useUpstreams = (expand?: UpstreamExpansion[], options = {}) => {
	return useQuery<Upstream[], Error>({
		queryKey: ["upstreams", { expand }],
		queryFn: () => fetchUpstreams(expand),
		staleTime: 60 * 1000,
		...options,
	});
};

export { fetchUpstreams, useUpstreams };
