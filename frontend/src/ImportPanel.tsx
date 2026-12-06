import { useEffect, useRef, useState } from "react";
import { api, count, errorMessage, fileUpload, type ColumnMapping, type ProfileKind,
  type UploadPreview, type UploadQuality, type Workspace } from "./api";
import { Icon, IssueList } from "./components";

const MAX_BYTES = 20 * 1024 * 1024;
const profileNames: Record<ProfileKind, string> = { activity: "Customer activity", engagement: "Subscription engagement" };

function columnName(headers: string[], index: number) {
  const name = headers[index];
  if (!name) return `Unnamed column ${index + 1}`;
  return headers.indexOf(name) === headers.lastIndexOf(name) ? name : `${name} (column ${index + 1})`;
}

export function ImportPanel({ close, complete, setBusy }: {
  close: () => void; complete: (workspace: Workspace) => void; setBusy: (busy: boolean) => void;
}) {
  const [file, setFile] = useState<File>();
  const [preview, setPreview] = useState<UploadPreview>();
  const [kind, setKind] = useState<ProfileKind>("activity");
  const [mapping, setMapping] = useState<ColumnMapping>({});
  const [quality, setQuality] = useState<UploadQuality>();
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const dragDepth = useRef(0);

  useEffect(() => { title.current?.focus({ preventScroll: true }); }, []);

  const fields = preview?.schemas[kind].fields ?? [];
  const missing = fields.filter(({ key, required }) => required && !(key in mapping));
  const mappedCount = Object.keys(mapping).length;
  const ready = !!preview && !missing.length && !message;

  async function inspect(picked: File) {
    setError("");
    setFile(undefined);
    setPreview(undefined);
    setQuality(undefined);
    if (!/\.csv$/i.test(picked.name)) {
      setError("Choose a file with the .csv extension.");
      return;
    }
    if (picked.size > MAX_BYTES) {
      setError("Choose a CSV file up to 20 MB.");
      return;
    }
    if (!picked.size) {
      setError("The CSV is empty. Add a header row and at least one customer.");
      return;
    }
    setBusy(true);
    setMessage("Checking CSV structure…");
    try {
      const inspected = await api<UploadPreview>("/upload/preview", fileUpload(picked));
      setFile(picked);
      setPreview(inspected);
      setKind(inspected.kind);
      setMapping(inspected.schemas[inspected.kind].suggested);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setMessage("");
      setBusy(false);
    }
  }

  function changeMapping(key: string, selected: string) {
    const next = { ...mapping };
    if (selected === "") delete next[key];
    else next[key] = Number(selected);
    setMapping(next);
    setQuality(undefined);
    setError("");
  }

  async function submit(validate: boolean) {
    if (!file || !ready) return;
    setBusy(true);
    setError("");
    setMessage(validate ? "Checking the mapped rows…" : "Importing and scoring customers…");
    const params = new URLSearchParams({ kind, mapping: JSON.stringify(mapping) });
    try {
      if (validate) {
        setQuality(await api<UploadQuality>(`/upload/validate?${params}`, fileUpload(file)));
      } else {
        params.set("name", file.name);
        complete(await api<Workspace>(`/upload?${params}`, fileUpload(file)));
      }
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
      setMessage("");
    }
  }

  return <section id="import-panel" className="card import-panel" aria-labelledby="import-title" aria-busy={!!message}>
    <header className="batch-results-header"><div><h2 id="import-title" ref={title} tabIndex={-1}>Import customer data</h2>
      <p>Preview your CSV and match its columns to the fields Churnlens uses.</p></div>
      <button className="button clear-button" type="button" disabled={!!message} onClick={close}>Cancel import</button>
    </header>
    <div className={`drop-zone${dragging ? " drag-active" : ""}`}
      onDragEnter={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        dragDepth.current++;
        if (!message) setDragging(true);
      }}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = message ? "none" : "copy";
      }}
      onDragLeave={(event) => {
        event.preventDefault();
        dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (!dragDepth.current) setDragging(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        dragDepth.current = 0;
        setDragging(false);
        if (message) return;
        const files = event.dataTransfer.files;
        if (files.length === 1) void inspect(files[0]);
        else if (files.length > 1) setError("Choose one customer CSV at a time.");
      }}>
      <span className="section-icon"><Icon name="upload"/></span>
      <div><strong>{file ? file.name : "Drag and drop a CSV here"}</strong>
        <p>{preview ? `${count(preview.row_count)} rows · ${count(preview.headers.length)} columns` : "CSV UTF-8, up to 20 MB"}</p></div>
      <button className="button secondary" type="button" disabled={!!message} onClick={() => input.current?.click()}>{file ? "Replace file" : "Choose CSV"}</button>
      <input ref={input} type="file" accept=".csv,text/csv" aria-label="Customer CSV" hidden onChange={(event) => {
        const picked = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        if (picked) void inspect(picked);
      }}/>
    </div>
    {preview && <>
      <section className="import-section" aria-labelledby="import-preview-title">
        <h3 id="import-preview-title">CSV preview</h3>
        <p>Showing the first {count(preview.rows.length)} data {preview.rows.length === 1 ? "row" : "rows"}.</p>
        {!!(preview.short_rows || preview.extra_rows) && <p className="range-note">
          {!!preview.short_rows && `${count(preview.short_rows)} rows have missing trailing cells. `}
          {!!preview.extra_rows && `${count(preview.extra_rows)} rows have extra cells and will be skipped.`}
        </p>}
        <div className="table-region import-preview" role="region" aria-label="Raw CSV preview" tabIndex={0}>
          <table className="results-table"><thead><tr><th scope="col">CSV line</th>
            {preview.headers.map((_, index) => <th scope="col" key={index}>{columnName(preview.headers, index)}</th>)}
          </tr></thead><tbody>{preview.rows.map(({ row, cells }) => <tr key={row}><th scope="row">{row}</th>
            {preview.headers.map((_, index) => <td key={index}>{cells[index] || <span className="empty-cell" aria-label="Blank cell">—</span>}</td>)}
          </tr>)}</tbody></table>
        </div>
      </section>
      <section className="import-section" aria-labelledby="import-mapping-title">
        <header className="batch-results-header"><div><h3 id="import-mapping-title">Column mapping</h3>
          <p>{count(mappedCount)} of {count(fields.length)} fields matched. Check the suggestions and adjust as needed.</p></div>
          <label className="field import-schema">Field set<select value={kind} disabled={!!message} onChange={(event) => {
            const next = event.target.value as ProfileKind;
            setKind(next);
            setMapping(preview.schemas[next].suggested);
            setQuality(undefined);
            setError("");
          }}><option value="activity">{profileNames.activity}</option><option value="engagement">{profileNames.engagement}</option></select></label>
        </header>
        <div className="import-mapping-grid">
          {fields.map(({ key, label, required }) => <label className="field import-mapping-field" key={key}>
            <span>{label}{required && <small> Required</small>}</span>
            <select value={mapping[key] ?? ""} disabled={!!message} onChange={(event) => changeMapping(key, event.target.value)}>
              <option value="">{required ? "Choose a CSV column" : "Leave unmapped"}</option>
              {preview.headers.map((_, index) => <option key={index} value={index}
                disabled={Object.entries(mapping).some(([other, value]) => other !== key && value === index)}>
                {columnName(preview.headers, index)}
              </option>)}
            </select>
          </label>)}
        </div>
        <p className="train-explanation import-mapping-note">The model estimates missing inputs using training data when available. Rows without a customer ID or monthly revenue are skipped. Outcomes can be blank.</p>
      </section>
      {quality && <div className="import-quality" role="status">
        <strong>{count(quality.count)} ready to score · {count(quality.skipped_count)} skipped</strong>
        <p>{count(quality.estimated_count)} rows with estimated inputs · {count(quality.labeled_count)} labeled rows</p>
        {quality.count > 0 && <p>{quality.trainable ? "Enough labeled outcomes to train and compare both models." : "Scoring will use an existing model. Training requires at least three Yes and three No outcomes."}</p>}
        <IssueList issues={quality.issues} total={quality.issue_count}/>
      </div>}
      <div className="import-footer">
        <p>{missing.length ? `Map ${missing.map(({ label }) => label).join(" and ")} to continue.` : "The imported customers will become the active portfolio."}</p>
        <div className="upload-actions"><button type="button" className="button secondary" disabled={!ready} onClick={() => void submit(true)}>Validate rows</button>
          <button type="button" className="button primary" disabled={!ready || quality?.count === 0} onClick={() => void submit(false)}>Import and score</button></div>
      </div>
    </>}
    {message && <p className="batch-status" role="status">{message}</p>}
    {error && <p className="form-message" role="alert">{error}</p>}
  </section>;
}
