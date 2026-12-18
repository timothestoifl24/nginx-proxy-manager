import { Field } from "formik";
import { useUpstreams } from "src/hooks";
import { intl, T } from "src/locale";

const validateUpstream = (value: number) => {
	return Number(value) > 0 ? undefined : intl.formatMessage({ id: "error.upstream.required" });
};

interface Props {
	name?: string;
}
export function UpstreamField({ name = "upstreamId" }: Props) {
	const { data, isLoading } = useUpstreams();

	return (
		<Field name={name} validate={validateUpstream}>
			{({ field, form }: any) => (
				<div className="mb-3">
					<label className="form-label" htmlFor={name}>
						<T id="upstream" />
					</label>
					<select
						id={name}
						className={`form-select ${form.errors[name] && form.touched[name] ? "is-invalid" : ""}`}
						required
						disabled={isLoading}
						{...field}
						onChange={(e) => form.setFieldValue(name, Number(e.target.value))}
					>
						<option value={0} disabled>
							{intl.formatMessage({ id: "upstream.choose" })}
						</option>
						{(data || []).map((upstream) => (
							<option key={upstream.id} value={upstream.id}>
								{upstream.name} ({intl.formatMessage({ id: "upstream.server-count" }, { count: upstream.servers.length })})
							</option>
						))}
					</select>
					{form.errors[name] && form.touched[name] ? (
						<div className="invalid-feedback">{form.errors[name]}</div>
					) : null}
					{!isLoading && !data?.length ? (
						<div className="form-hint">
							<T id="upstream.none-yet" />
						</div>
					) : null}
				</div>
			)}
		</Field>
	);
}
