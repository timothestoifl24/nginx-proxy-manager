import { IconInfoCircle, IconPlus, IconTrash } from "@tabler/icons-react";
import { useFormikContext } from "formik";
import OverlayTrigger from "react-bootstrap/OverlayTrigger";
import Popover from "react-bootstrap/Popover";
import type { UpstreamServer } from "src/api/backend";
import { intl, T } from "src/locale";

// nginx refuses "backup" servers with methods that pick the server from the client
export const BACKUP_INCOMPATIBLE_METHODS = ["ip_hash"];

export const blankUpstreamServer = (): UpstreamServer => ({
	host: "",
	port: 80,
	weight: 1,
	maxFails: 1,
	failTimeout: "30s",
	backup: false,
	down: false,
});

export function InfoPopover({ messageId }: { messageId: string }) {
	const popover = (
		<Popover>
			<Popover.Body>{intl.formatMessage({ id: messageId })}</Popover.Body>
		</Popover>
	);
	return (
		<OverlayTrigger trigger={["hover", "focus"]} placement="top" overlay={popover}>
			<span className="ms-1 text-muted" style={{ cursor: "help" }}>
				<IconInfoCircle size={14} />
			</span>
		</OverlayTrigger>
	);
}

interface Props {
	name?: string;
	methodName?: string;
}
export function UpstreamServersFields({ name = "servers", methodName = "lbMethod" }: Props) {
	const { values, setFieldValue } = useFormikContext<any>();
	const servers: UpstreamServer[] = values[name] || [];
	const backupDisabled = BACKUP_INCOMPATIBLE_METHODS.includes(values[methodName]);

	const setServers = (updated: UpstreamServer[]) => setFieldValue(name, updated);

	const handleChange = (idx: number, field: keyof UpstreamServer, value: string | number | boolean) => {
		setServers(servers.map((s, i) => (i === idx ? { ...s, [field]: value } : s)));
	};

	return (
		<>
			{servers.map((server, idx) => (
				<div key={idx} className="card mb-3">
					<div className="card-body p-3">
						<div className="row g-2 mb-2">
							<div className="col-sm-6">
								<label className="form-label" htmlFor={`upstream-host-${idx}`}>
									<T id="upstream.host" />
								</label>
								<input
									id={`upstream-host-${idx}`}
									type="text"
									className="form-control"
									placeholder="192.168.1.10"
									autoComplete="off"
									required
									value={server.host}
									onChange={(e) => handleChange(idx, "host", e.target.value.trim())}
								/>
							</div>
							<div className="col-sm-3">
								<label className="form-label" htmlFor={`upstream-port-${idx}`}>
									<T id="upstream.port" />
								</label>
								<input
									id={`upstream-port-${idx}`}
									type="number"
									min={1}
									max={65535}
									className="form-control"
									required
									value={server.port}
									onChange={(e) => handleChange(idx, "port", Number(e.target.value))}
								/>
							</div>
							<div className="col-sm-3">
								<label className="form-label" htmlFor={`upstream-weight-${idx}`}>
									<T id="upstream.weight" />
									<InfoPopover messageId="upstream.weight.help" />
								</label>
								<input
									id={`upstream-weight-${idx}`}
									type="number"
									min={1}
									max={1000}
									className="form-control"
									required
									value={server.weight}
									onChange={(e) => handleChange(idx, "weight", Number(e.target.value))}
								/>
							</div>
						</div>
						<div className="row g-2 align-items-end">
							<div className="col-sm-3">
								<label className="form-label" htmlFor={`upstream-maxfails-${idx}`}>
									<T id="upstream.max-fails" />
									<InfoPopover messageId="upstream.max-fails.help" />
								</label>
								<input
									id={`upstream-maxfails-${idx}`}
									type="number"
									min={0}
									max={1000}
									className="form-control"
									required
									value={server.maxFails}
									onChange={(e) => handleChange(idx, "maxFails", Number(e.target.value))}
								/>
							</div>
							<div className="col-sm-3">
								<label className="form-label" htmlFor={`upstream-failtimeout-${idx}`}>
									<T id="upstream.fail-timeout" />
									<InfoPopover messageId="upstream.fail-timeout.help" />
								</label>
								<input
									id={`upstream-failtimeout-${idx}`}
									type="text"
									className="form-control"
									placeholder="30s"
									pattern="[0-9]+(ms|s|m|h|d)?"
									required
									value={server.failTimeout}
									onChange={(e) => handleChange(idx, "failTimeout", e.target.value.trim())}
								/>
							</div>
							<div className="col-sm-2">
								<label className="form-check form-switch mb-2">
									<input
										type="checkbox"
										className="form-check-input"
										checked={server.backup && !backupDisabled}
										disabled={backupDisabled}
										onChange={(e) => handleChange(idx, "backup", e.target.checked)}
									/>
									<span className="form-check-label">
										<T id="upstream.backup" />
										<InfoPopover messageId="upstream.backup.help" />
									</span>
								</label>
							</div>
							<div className="col-sm-2">
								<label className="form-check form-switch mb-2">
									<input
										type="checkbox"
										className="form-check-input"
										checked={server.down}
										onChange={(e) => handleChange(idx, "down", e.target.checked)}
									/>
									<span className="form-check-label">
										<T id="upstream.down" />
										<InfoPopover messageId="upstream.down.help" />
									</span>
								</label>
							</div>
							<div className="col-sm-2 text-end">
								<button
									type="button"
									className="btn btn-ghost-danger btn-icon mb-1"
									title={intl.formatMessage({ id: "action.delete" })}
									disabled={servers.length < 2}
									onClick={() => setServers(servers.filter((_, i) => i !== idx))}
								>
									<IconTrash size={18} />
								</button>
							</div>
						</div>
					</div>
				</div>
			))}
			<button type="button" className="btn btn-sm" onClick={() => setServers([...servers, blankUpstreamServer()])}>
				<IconPlus size={16} />
				<T id="upstream.add-server" />
			</button>
		</>
	);
}
