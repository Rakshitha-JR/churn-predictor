import { lazy, Suspense, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { algorithmNames, api, errorMessage, json, modelNames, type Assessment, type Profile, type Score, type Workspace } from "./api";
import { Icon } from "./components";
import { Playbook } from "./Playbook";
import { Predict } from "./Predict";
import { BatchView, Insights, TrainView } from "./Workflows";
import "./styles.css";

const Overview = lazy(async () => ({ default: (await import("./Overview")).Overview }));

const routes = [
  { name: "dashboard", label: "Dashboard", icon: "dashboard" },
  { name: "customers", label: "Customers", icon: "people" },
  { name: "model", label: "Model", icon: "insights" },
  { name: "playbook", label: "Playbook", icon: "playbook" },
  { name: "upload", label: "Upload Data", icon: "upload" },
] as const;
type Section = typeof routes[number]["name"];
const secondaryRoutes = { prediction: "customers", train: "model", insights: "model", batch: "upload" } as const;
type View = Section | keyof typeof secondaryRoutes;
type Theme = "light" | "dark";

function readView(): View | undefined {
  const [path] = location.hash.split("?", 1);
  return Object.keys(secondaryRoutes).concat(routes.map(({ name }) => name))
    .find((name) => path === `#${name}-view`) as View | undefined;
}

function readSegment() {
  return new URLSearchParams(location.hash.split("?", 2)[1]).get("segment");
}

function readTheme(): Theme {
  try {
    const stored = localStorage.getItem("churnlens-theme");
    if (stored === "light" || stored === "dark") return stored;
  } catch {
    // The theme still works when browser storage is unavailable.
  }
  return matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function App() {
  const [view, setView] = useState<View>(() => readView() ?? "dashboard");
  const [segment, setSegment] = useState(readSegment);
  const [workspace, setWorkspace] = useState<Workspace>();
  const [selected, setSelected] = useState<Assessment | null>(null);
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [loadingProfile, setLoadingProfile] = useState(false);
  const [theme, setTheme] = useState(readTheme);
  const [loadAttempt, setLoadAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    api<Workspace>("/workspace", { signal: controller.signal })
      .then(setWorkspace)
      .catch((failure) => { if (!controller.signal.aborted) setLoadError(errorMessage(failure)); });
    return () => controller.abort();
  }, [loadAttempt]);

  useEffect(() => {
    const change = () => {
      const route = readView();
      if (route || !location.hash) {
        setView(route ?? "dashboard");
        setSegment(readSegment());
        setError("");
        window.scrollTo(0, 0);
        document.getElementById("main")?.focus({ preventScroll: true });
      }
    };
    window.addEventListener("hashchange", change);
    return () => window.removeEventListener("hashchange", change);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute(
      "content", getComputedStyle(document.documentElement).getPropertyValue("--canvas").trim(),
    );
  }, [theme]);

  function changeTheme() {
    const next = theme === "light" ? "dark" : "light";
    setTheme(next);
    try {
      localStorage.setItem("churnlens-theme", next);
    } catch {
      // Keep the selection for the current session.
    }
  }

  function update(next: Workspace) {
    if (workspace?.model.version !== next.model.version) setSelected(null);
    setWorkspace(next);
  }

  function showPrediction(assessment: Assessment) {
    setSelected(assessment);
    setRevision((value) => value + 1);
    location.hash = "#prediction-view";
  }

  async function open(load: () => Promise<Assessment>) {
    setLoadingProfile(true);
    setError("");
    try {
      showPrediction(await load());
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setLoadingProfile(false);
    }
  }

  function openBatch(profile: Profile) {
    void open(async () => ({ profile, score: await api<Score>("/predict", json(profile)) }));
  }

  const section = view in secondaryRoutes ? secondaryRoutes[view as keyof typeof secondaryRoutes] : view;
  const title = routes.find(({ name }) => name === section)?.label;
  return <>
    <a className="skip" href="#main">Skip to content</a>
    <aside className="sidebar">
      <div className="sidebar-header">
        <a className="brand" href="#dashboard-view" aria-label="Churnlens home"><span className="brand-mark"><Icon name="brand"/></span>
          <span>Churnlens<small>Retention analytics</small></span></a>
        <button className="theme-toggle" type="button" onClick={changeTheme} aria-label="Dark mode" aria-pressed={theme === "dark"}>
          <Icon name={theme === "dark" ? "sun" : "moon"}/>
        </button>
      </div>
      <nav className="nav" aria-label="Workspace">
        {routes.map(({ name, label, icon }) => <a key={name} href={`#${name}-view`} className="nav-item" aria-current={section === name ? "page" : undefined}>
          <Icon name={icon}/>{label}
        </a>)}
      </nav>
      <div className="model-status"><span className={`status-dot${workspace ? " ready" : loadError ? " failed" : ""}`} aria-hidden="true"/>
        <div><strong>{workspace ? "Model ready" : loadError ? "Model unavailable" : "Loading model…"}</strong>
          {workspace && <small>{algorithmNames[workspace.model.algorithm]}</small>}</div>
      </div>
    </aside>
    <div className="workspace">
      <header className="topbar"><div className="breadcrumb"><span>Workspace</span><span aria-hidden="true">/</span><strong>{title}</strong></div>
        {workspace && <a href="#model-view" className="dataset-label"><Icon name="insights"/>{modelNames[workspace.model.source]}</a>}
      </header>
      <main className="main" id="main" tabIndex={-1}>
        {loadError && <div className="card">
          <p className="form-message" role="alert">{loadError} Check that the local Churnlens server is running.</p>
          <button className="button secondary retry-workspace" type="button" onClick={() => { setLoadError(""); setLoadAttempt(loadAttempt + 1); }}>Retry loading workspace</button>
        </div>}
        {!workspace && !loadError && <p className="batch-status" role="status">Loading the local workspace…</p>}
        {error && <p className="form-message" role="alert">{error}</p>}
        {loadingProfile && <p className="batch-status" role="status">Loading customer profile…</p>}
        {workspace && <>
          {section === "customers" && <nav className="section-nav" aria-label="Customers">
            <a href="#customers-view" aria-current={view === "customers" ? "page" : undefined}>Customer list</a>
            <a href="#prediction-view" aria-current={view === "prediction" ? "page" : undefined}>Predict churn</a>
          </nav>}
          {section === "model" && <nav className="section-nav" aria-label="Model">
            <a href="#model-view" aria-current={view !== "train" ? "page" : undefined}>Model insights</a>
            <a href="#train-view" aria-current={view === "train" ? "page" : undefined}>Model training</a>
          </nav>}
          {section === "upload" && <nav className="section-nav" aria-label="Data uploads">
            <a href="#upload-view" aria-current={view === "upload" ? "page" : undefined}>Import portfolio</a>
            <a href="#batch-view" aria-current={view === "batch" ? "page" : undefined}>Batch scoring</a>
          </nav>}
          {(view === "dashboard" || view === "customers" || view === "upload") && <Suspense fallback={<p className="batch-status" role="status">Loading {title?.toLowerCase()}…</p>}>
            <Overview key={`${view}-${segment ?? ""}`} workspace={workspace} update={update} open={showPrediction} mode={view} segment={segment}/>
          </Suspense>}
          {view === "playbook" && <Playbook summary={workspace.playbook}/>}
          {view === "prediction" && <Predict key={`${revision}-${workspace.model.version}`} features={workspace.features} initial={selected} source={workspace.model.source}/>}
          {view === "batch" && <BatchView open={openBatch}/>}
          {view === "train" && <TrainView workspace={workspace} update={update}/>}
          {(view === "model" || view === "insights") && <Insights model={workspace.model}/>}
        </>}
        <footer className="footer"><span><Icon name="shield"/> Customer data stays on this machine.</span>
          {workspace && <span>{workspace.demo ? "Demo workspace · Simulated customer data" : "Local customer portfolio"}</span>}
        </footer>
      </main>
    </div>
  </>;
}

createRoot(document.getElementById("root")!).render(<App/>);
