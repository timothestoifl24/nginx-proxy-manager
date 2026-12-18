import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createUpstream, getUpstream, type Upstream, type UpstreamExpansion, updateUpstream } from "src/api/backend";

const fetchUpstream = (id: number | "new", expand: UpstreamExpansion[] = ["owner"]) => {
	if (id === "new") {
		return Promise.resolve({
			id: 0,
			name: "",
			lbMethod: "round_robin",
			servers: [],
			meta: {},
		} as Upstream);
	}
	return getUpstream(id, expand);
};

const useUpstream = (id: number | "new", expand?: UpstreamExpansion[], options = {}) => {
	return useQuery<Upstream, Error>({
		queryKey: ["upstream", id, expand],
		queryFn: () => fetchUpstream(id, expand),
		staleTime: 60 * 1000, // 1 minute
		...options,
	});
};

const useSetUpstream = () => {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (values: Upstream) => (values.id ? updateUpstream(values) : createUpstream(values)),
		onSuccess: async ({ id }: Upstream) => {
			queryClient.invalidateQueries({ queryKey: ["upstream", id] });
			queryClient.invalidateQueries({ queryKey: ["upstreams"] });
			queryClient.invalidateQueries({ queryKey: ["audit-logs"] });
			queryClient.invalidateQueries({ queryKey: ["proxy-hosts"] });
		},
	});
};

export { useUpstream, useSetUpstream };
