import { useEffect, useState } from "react";
import { AlertIcon } from "./icons.jsx";
import { plural } from "./overview.jsx";
import { otherCounts } from "./agent.jsx";

const big = n => n === null ? "not measured" : n >= 1e6 ? `${(n / 1e6).toFixed(1)} M` : n >= 1e3 ? `${Math.round(n / 1e3)} k` : String(n);
const week = day => new Date(`${day}T00:00:00Z`).toLocaleDateString([], { day: "numeric", month: "short", timeZone: "UTC" });
const tenths = n => Math.round(n * 10) / 10;
const UNITS = ["B", "kB", "MB", "GB", "TB"];
const disk = n => { let k = 0; while (n >= 1000 && k < UNITS.length - 1) { n /= 1000; k++; } return `${k ? n.toFixed(1) : n} ${UNITS[k]}`; };
const ROUND = "A round is one repair of review or QA findings, not a CI fix or a new cycle after a merge of main.";
const NONE = "not recorded yet", WEEK_AXIS = "Week that starts on Monday (UTC)";

function useStats(project, numbers) {
  const [state, set] = useState({ project: undefined });
  useEffect(() => {
    let live = true;
    const done = value => live && set({ project, ...value });
    fetch(`/app/stats${project ? `?project=${encodeURIComponent(project)}` : ""}`)
      .then(async reply => done(reply.ok ? { stats: await reply.json() } : { problem: (await reply.text()).trim() }))
      .catch(() => done({ problem: "The board cannot reach its server on this Mac." }));
    return () => { live = false; };
  }, [project, numbers]);
  return state.project === project ? state : {};
}

function Chart({ title, axis, x, y, rows, across, value = row => String(row.value) }) {
  const max = Math.max(1, ...rows.map(row => row.value));
  return (
    <figure className="card chart">
      <figcaption className="card-h"><h2>{title}</h2></figcaption>
      {!rows.length ? <p className="empty">None in the last 8 weeks.</p> : across ? (
        <div className="hbars" aria-hidden="true">{rows.map(row => (
          <div key={row.label} title={`${row.label}: ${value(row)}`}><span className="n">{row.label}</span><span><i style={{ width: `${row.value / max * 100}%` }} /></span><span className="v">{value(row)}</span></div>
        ))}</div>
      ) : <>
        <p className="u" aria-hidden="true">{y}</p>
        <div className="cols" aria-hidden="true">{rows.map(row => <div key={row.label} title={`${row.label}: ${value(row)}`}>{row.value === null ? <b>–</b> : <><b>{value(row)}</b><i style={{ height: `${row.value / max * 100}%` }} /></>}</div>)}</div>
        <div className="xs" aria-hidden="true">{rows.map(row => <span key={row.label}>{row.tick ?? row.label}</span>)}</div>
        <p className="u ux" aria-hidden="true">{x}</p>
      </>}
      <p className="ax">{axis}</p>
      <table className="sr"><caption>{title}. {axis}</caption><tbody>{rows.map(row => <tr key={row.label}><th scope="row">{row.label}</th><td>{value(row)}</td></tr>)}</tbody></table>
    </figure>
  );
}

const TOP = 6;
function byProject(projects, field) {
  const rows = projects.filter(row => row[field] > 0).sort((a, b) => b[field] - a[field]).map(row => ({ ...row, label: `${row.name}${row.archived ? " (archived)" : ""}`, value: row[field] }));
  if (rows.length <= TOP + 1) return rows;
  const rest = rows.slice(TOP);
  return [...rows.slice(0, TOP), { label: `${rest.length} others`, value: tenths(rest.reduce((n, row) => n + row.value, 0)), tokens: rest.reduce((n, row) => row.tokens === null ? n : n + row.tokens, null) }];
}

function Numbers({ stats }) {
  const { total, weeks } = stats, at = (list, i) => ({ label: `week of ${week(weeks[i])}`, tick: week(weeks[i]), value: list[i] });
  const perWeek = list => weeks.map((_, i) => at(list, i));
  const tiles = [
    [total.merged, "pull requests merged", total.undated ? `last 8 weeks; ${total.undated} more have no merge date` : "last 8 weeks"],
    [total.open, "open tasks", "now"],
    [total.needs, "need you", "questions and merges that wait for you, now"],
    [`${total.hours} h`, "agent time", `from start to end of ${plural(total.runs - total.noTime, "ended run")}, last 8 weeks`],
    [big(total.tokens), "weighted tokens", [total.measure.uncounted ? `${total.measure.uncounted} of ${total.runs} runs have no weighted count and are left out` : "last 8 weeks", otherCounts(total.measure)].filter(Boolean).join("; ")],
    total.rounds ? [`${total.rounds.share}%`, "needed a repair", `mean ${total.rounds.mean} rounds per merged pull request, last 8 weeks. ${ROUND}`]
      : ["none", "needed a repair", `no merged pull request in the last 8 weeks. ${ROUND}`],
    [disk(total.disk), "logbook disk use", `${plural(stats.logbooks, "logbook")} on this Mac, with the kept briefs and reports, now`],
    [NONE, "money spent", "the logbooks do not keep it"],
    [NONE, "your own time", "the logbooks do not keep it"],
  ];
  const all = stats.project === null;
  return <>
    <section className="kpis stat-tiles" aria-label="Totals">{tiles.map(([n, label, hint]) => (
      <div className={`kpi${[NONE, "not measured"].includes(n) ? " none" : ""}`} key={label}><div className="n">{n}</div><div className="l">{label}</div><div className="h">{hint}</div></div>
    ))}</section>
    <div className="charts">
      <Chart title="Merged pull requests per week" y="Pull requests" x={WEEK_AXIS} axis="Pull requests, by the week they merged." rows={perWeek(stats.perWeek.merged)} />
      <Chart title="Agent time per week" y="Hours" x={WEEK_AXIS} axis="Hours from start to end of each ended run, by the week it ended. The runs of a task that moved to the shared logbook stay in its old logbook and count here." rows={perWeek(stats.perWeek.hours)} />
      <Chart title="Weighted tokens per week" y="Weighted tokens" x={WEEK_AXIS} axis={`Weighted tokens of the runs that have a weighted count, by the week the run ended: the run's summed usage over all its API calls, weighted by price.${stats.perWeek.tokens.includes(null) ? " A dash (–) means not measured: no run of that week has a weighted count." : ""}`} rows={perWeek(stats.perWeek.tokens)} value={row => big(row.value)} />
      <Chart title="Repair rounds per merged pull request" y="Pull requests" x="Repair rounds" axis={`Pull requests merged in the last 8 weeks, by their repair rounds. ${ROUND}`} rows={stats.rounds.map(row => ({ label: row.label, value: row.count }))} />
      <Chart title="Open tasks by state" axis="Open tasks now, by their state." across rows={stats.open.map(row => ({ label: row.word, value: row.count }))} />
      {all && <Chart title="Merged pull requests by project" axis="Pull requests merged in the last 8 weeks." across rows={byProject(stats.projects, "merged")} />}
      {all && <Chart title="Agent time and tokens by project" axis="Hours of ended runs and their weighted tokens, last 8 weeks." across rows={byProject(stats.projects, "hours")} value={row => `${row.value} h · ${big(row.tokens)}`} />}
      {all && <Chart title="Logbook disk use by project" axis="Disk use of each project's logbooks on this Mac, now." across rows={byProject(stats.projects, "disk")} value={row => disk(row.value)} />}
      {all && <Chart title="Need you, by project" axis="Questions and merges that wait for you now." across rows={byProject(stats.projects, "needs")} />}
    </div>
  </>;
}

export function Stats({ all, params }) {
  const projects = all.projects, asked = params.get("show"), show = projects.some(project => project.key === asked) ? asked : null;
  const { stats, problem } = useStats(show, all.stats);
  const pick = event => { const next = new URLSearchParams(params); event.target.value ? next.set("show", event.target.value) : next.delete("show"); location.hash = `stats?${next}`; };
  const books = (show ? projects.filter(project => project.key === show) : projects).reduce((n, project) => n + project.books.length, 0);
  return <>
    <div className="page-h">
      <h1>Stats</h1>
      <p>Numbers and charts from the logbooks on this Mac: the last 8 weeks, and the open work now.</p>
    </div>
    <label className="stat-pick">Show <select value={show ?? ""} onChange={pick}>
      <option value="">All projects</option>
      {projects.map(project => <option key={project.key} value={project.key}>{project.name}{project.archived ? " (archived)" : ""}</option>)}
    </select></label>
    {asked && !show && <p className="banner" role="status">This board shows no project {asked.slice(0, 80)}, so Stats shows all projects.</p>}
    {problem ? <div className="banner fail" role="alert"><AlertIcon /><div><b>The board cannot give the numbers now.</b> {problem}</div></div>
      : !stats ? <div role="status"><p className="loading">Reading {plural(books, "logbook")}.</p><div className="card about-skel"><i /><i /></div></div>
      : <>
        {stats.gaps.length > 0 && <div className="banner fail" role="alert"><AlertIcon /><div><b>The numbers below are not complete.</b> The board cannot read every logbook file, so they leave out:
          <ul>{stats.gaps.map(gap => <li key={gap.what}>{gap.what}</li>)}</ul></div></div>}
        {stats.empty ? <p className="card empty">No numbers yet. Stats starts when a project records its first task.</p> : <Numbers stats={stats} />}
      </>}
  </>;
}
