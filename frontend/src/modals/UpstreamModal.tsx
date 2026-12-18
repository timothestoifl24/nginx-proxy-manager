import EasyModal, { type InnerModalProps } from "ez-modal-react";
import { Field, Form, Formik } from "formik";
import { type ReactNode, useState } from "react";
import { Alert } from "react-bootstrap";
import Modal from "react-bootstrap/Modal";
import type { Upstream, UpstreamServer } from "src/api/backend";
import {
	BACKUP_INCOMPATIBLE_METHODS,
	Button,
	blankUpstreamServer,
	InfoPopover,
	Loading,
	UpstreamServersFields,
} from "src/components";
import { useSetUpstream, useUpstream } from "src/hooks";
import { intl, T } from "src/locale";
import { validateString } from "src/modules/Validations";
import { showObjectSuccess } from "src/notifications";

const showUpstreamModal = (id: number | "new") => {
	EasyModal.show(UpstreamModal, { id });
};

interface Props extends InnerModalProps {
	id: number | "new";
}
const UpstreamModal = EasyModal.create(({ id, visible, remove }: Props) => {
	const { data, isLoading, error } = useUpstream(id);
	const { mutate: setUpstream } = useSetUpstream();
	const [errorMsg, setErrorMsg] = useState<ReactNode | null>(null);
	const [isSubmitting, setIsSubmitting] = useState(false);

	// Mirrors the backend rules in lib/upstream.js, so the common mistakes don't need a round trip
	const validate = (values: Upstream): string | null => {
		if (!values.servers.some((s) => !s.backup)) {
			return intl.formatMessage({ id: "error.upstream.needs-primary" });
		}
		const keys = values.servers.map((s) => `${s.host.toLowerCase()}:${s.port}`);
		if (new Set(keys).size !== keys.length) {
			return intl.formatMessage({ id: "error.upstream.duplicate-server" });
		}
		return null;
	};

	const onSubmit = async (values: Upstream, { setSubmitting }: any) => {
		if (isSubmitting) return;

		const payload: Upstream = {
			id: id === "new" ? undefined : id,
			name: values.name,
			lbMethod: values.lbMethod,
			servers: values.servers.map((s: UpstreamServer) => ({
				...s,
				// The switch is disabled for these methods, make sure a stale value isn't sent
				backup: BACKUP_INCOMPATIBLE_METHODS.includes(values.lbMethod) ? false : s.backup,
			})),
		};

		const vErr = validate(payload);
		if (vErr) {
			setErrorMsg(vErr);
			setSubmitting(false);
			return;
		}

		setIsSubmitting(true);
		setErrorMsg(null);

		setUpstream(payload, {
			onError: (err: any) => setErrorMsg(<T id={err.message} />),
			onSuccess: () => {
				showObjectSuccess("upstream", "saved");
				remove();
			},
			onSettled: () => {
				setIsSubmitting(false);
				setSubmitting(false);
			},
		});
	};

	return (
		<Modal show={visible} onHide={remove} size="lg">
			{!isLoading && error && (
				<Alert variant="danger" className="m-3">
					{error?.message || "Unknown error"}
				</Alert>
			)}
			{isLoading && <Loading noLogo />}
			{!isLoading && data && (
				<Formik
					initialValues={
						{
							name: data.name || "",
							lbMethod: data.lbMethod || "round_robin",
							servers: data.servers?.length ? data.servers : [blankUpstreamServer()],
						} as Upstream
					}
					onSubmit={onSubmit}
				>
					{() => (
						<Form>
							<Modal.Header closeButton>
								<Modal.Title>
									<T id={data.id ? "object.edit" : "object.add"} tData={{ object: "upstream" }} />
								</Modal.Title>
							</Modal.Header>
							<Modal.Body>
								<Alert variant="danger" show={!!errorMsg} onClose={() => setErrorMsg(null)} dismissible>
									{errorMsg}
								</Alert>
								<p className="text-secondary">
									<T id="upstream.subtitle" />
								</p>
								<div className="row">
									<div className="col-md-7">
										<Field name="name" validate={validateString(1, 255)}>
											{({ field, form }: any) => (
												<div className="mb-3">
													<label htmlFor="name" className="form-label">
														<T id="column.name" />
													</label>
													<input
														id="name"
														type="text"
														required
														autoComplete="off"
														className={`form-control ${form.errors.name && form.touched.name ? "is-invalid" : ""}`}
														{...field}
													/>
													{form.errors.name && form.touched.name ? (
														<div className="invalid-feedback">{form.errors.name}</div>
													) : null}
												</div>
											)}
										</Field>
									</div>
									<div className="col-md-5">
										<Field name="lbMethod">
											{({ field }: any) => (
												<div className="mb-3">
													<label htmlFor="lbMethod" className="form-label">
														<T id="upstream.method" />
														<InfoPopover messageId="upstream.method.help" />
													</label>
													<select id="lbMethod" className="form-select" {...field}>
														<option value="round_robin">
															{intl.formatMessage({ id: "upstream.method.round-robin" })}
														</option>
														<option value="least_conn">
															{intl.formatMessage({ id: "upstream.method.least-conn" })}
														</option>
														<option value="ip_hash">
															{intl.formatMessage({ id: "upstream.method.ip-hash" })}
														</option>
													</select>
												</div>
											)}
										</Field>
									</div>
								</div>
								<h4 className="py-2">
									<T id="upstream.servers" />
								</h4>
								<UpstreamServersFields />
							</Modal.Body>
							<Modal.Footer>
								<Button data-bs-dismiss="modal" onClick={remove} disabled={isSubmitting}>
									<T id="cancel" />
								</Button>
								<Button
									type="submit"
									actionType="primary"
									className="ms-auto bg-teal"
									data-bs-dismiss="modal"
									isLoading={isSubmitting}
									disabled={isSubmitting}
								>
									<T id="save" />
								</Button>
							</Modal.Footer>
						</Form>
					)}
				</Formik>
			)}
		</Modal>
	);
});

export { showUpstreamModal };
