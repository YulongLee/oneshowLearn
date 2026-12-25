import { useEffect, useRef, useState } from "react";
import { ArrowRight, Plus } from "@phosphor-icons/react";
import { api } from "./api.js";
import { OPC_PHASES } from "./opc-model.js";
import "./admin-publishing.css";

const newChapter = {packId: "", title: "", summary: "", phase: 0, sortOrder: 1, status: "draft"};

export function AdminOpc({ navigate }) {
  const formRef = useRef(null);
  const [steps, setSteps] = useState([]);
  const [packs, setPacks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [form, setForm] = useState(newChapter);
  const original = useRef(newChapter);
  const resetForm = value => { original.current = value; setForm(value); };
  const dirty = JSON.stringify(form) !== JSON.stringify(original.current);
  const canDiscard = () => !dirty || window.confirm("放弃未保存的章节修改？");
  useEffect(() => {
    if (!dirty && !busy) return;
    const guard = event => {
      if (event.type === "beforeunload") {
        event.preventDefault();
        event.returnValue = "";
      } else if (busy || !canDiscard()) event.preventDefault();
    };
    window.addEventListener("beforeunload", guard);
    window.addEventListener("oneshowlearn:before-navigate", guard);
    return () => {
      window.removeEventListener("beforeunload", guard);
      window.removeEventListener("oneshowlearn:before-navigate", guard);
    };
  }, [dirty, busy]);
  const load = async () => {
    setLoading(true);
    setError("");
    setMessage("");
    try {
      const [a, b] = await Promise.all([
        api("/admin/opc/steps"),
        api("/admin/packs"),
      ]);
      setSteps(a.items);
      setPacks(b.items);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    load();
  }, []);
  const edit = async step => {
    if (busy || !canDiscard()) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      // The CMS version covers both the chapter and its phase. Capture it at open, not at save.
      const {steps} = await api(`/admin/cms/packs/${step.pack_id}`);
      const item = steps.find(s => s.id === step.id);
      if (!item?.version) throw new Error("章节信息已变化，请刷新列表后重新选择。");
      resetForm({
        id: item.id, version: item.version, packId: item.pack_id, title: item.title,
        summary: item.summary, phase: item.phase ?? 0, sortOrder: item.sort_order, status: item.status,
      });
      formRef.current?.scrollIntoView({block:"center"});
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const assign = async (id, phase) => {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const result = await api(`/admin/opc/steps/${id}`, {
        method: "PUT",
        body: JSON.stringify({ phase: phase ? Number(phase) : null }),
      });
      if (!result?.ok) throw new Error("阶段关联未确认，请刷新列表核对。");
      setSteps((v) =>
        v.map((s) =>
          s.id === id ? { ...s, phase: phase ? Number(phase) : null } : s,
        ),
      );
      setMessage(phase ? "阶段关联已保存。" : "已取消关联，章节和内容仍保留。");
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const save = async (e) => {
    e.preventDefault();
    if (busy || loading) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const {item} = await api(form.id ? `/admin/cms/steps/${form.id}` : "/admin/cms/steps", {
        method: form.id ? "PUT" : "POST",
        headers: form.id ? {"If-Match": form.version} : {},
        body: JSON.stringify({
          pack_id: Number(form.packId),
          title: form.title,
          summary: form.summary,
          sort_order: Number(form.sortOrder),
          status: form.status,
          phase: form.phase,
        }),
      });
      if (!item?.id || item.phase !== form.phase || (form.id && item.id !== form.id)) {
        throw new Error("未能确认保存结果，请先刷新列表核对章节。");
      }
      resetForm({...newChapter, packId: item.pack_id, sortOrder: Math.min(100000, item.sort_order + 1)});
      try {
        const refreshed = await api("/admin/opc/steps");
        setSteps(refreshed.items);
        setMessage(item.phase ? `章节已保存，已编入第 ${item.phase} 阶段。` : "章节已保存，未编入 AI OPC。");
      } catch (error) {
        setError(`章节已保存，列表刷新失败，请重新加载，无需重复提交。${error.message}`);
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <div className="admin-page-head">
        <div>
          <h1>学习阶段</h1>
          <p>将课程章节编入 AI OPC 的五个学习阶段。章节沿用原课程的内容和访问权限。</p>
        </div>
        <button className="admin-primary" onClick={() => navigate("/opc")}>
          查看学习空间
          <ArrowRight size={16} />
        </button>
      </div>
      {error && (
        <div className="admin-error" role="alert">
          {error}
          <button disabled={busy || loading} onClick={load}>重新加载</button>
        </div>
      )}
      {message && (
        <div className="admin-success" role="status">
          {message}
        </div>
      )}
      <section className="admin-panel">
        <div className="admin-section-title">
          <div>
            <h2>阶段内容概览</h2>
            <p>按阶段查看已编排的章节数量，包含尚未发布的章节。</p>
          </div>
          <button
            className="admin-primary"
            onClick={() => navigate("/admin/content")}
          >
            管理课程资料
            <ArrowRight size={15} />
          </button>
        </div>
        <div className="admin-card-grid publishing-phases">
          {OPC_PHASES.map((p) => (
            <article key={p.id}>
              <span>阶段 {p.id}</span>
              <h3>{p.title}</h3>
              <p>{p.subtitle}</p>
              <small>
                {loading ? "正在读取…" : `${steps.filter((s) => s.phase === p.id).length} 个已编排章节`}
              </small>
            </article>
          ))}
        </div>
      </section>
      <section className="admin-panel">
        <div className="admin-section-title">
          <div>
            <h2>章节与阶段关联</h2>
            <p>修改下方阶段会立即保存。每章只能选择一个阶段，取消关联不会删除内容。</p>
          </div>
        </div>
        {loading ? (
          <p>正在加载…</p>
        ) : (
          <div className="admin-opc-mappings">
            {steps.map((s) => (
              <div key={s.id} className="admin-opc-mapping">
                <div>
                  <strong>{s.title}</strong>
                  <small>
                    {s.pack_title} ·{" "}
                    {
                      { published: "已发布", draft: "草稿", archived: "归档" }[
                        s.status
                      ]
                    }{" "}
                    · {s.content_count} 项已发布资料
                  </small>
                  <button type="button" className="admin-opc-edit" disabled={busy} onClick={() => edit(s)}>编辑章节与发布状态</button>
                </div>
                <label>
                  AI OPC 阶段
                  <select
                    aria-label={`${s.title}的 AI OPC 阶段`}
                    disabled={busy || form.id === s.id}
                    value={s.phase || ""}
                    onChange={(e) => assign(s.id, e.target.value)}
                  >
                    <option value="">不编入 AI OPC</option>
                    {OPC_PHASES.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.id}. {p.title}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            ))}
            {!steps.length && <p>先创建课程章节，再添加学习资料。</p>}
          </div>
        )}
      </section>
      <section className="admin-panel">
        <div className="admin-section-title">
          <div>
            <h2>{form.id ? "编辑课程章节" : "新增课程章节"}</h2>
            <p>
              章节对应一个实践主题，章节下的文档、模板和视频在学习空间逐项展示。
            </p>
          </div>
        </div>
        <form ref={formRef} className="admin-opc-form" onSubmit={save}>
          <fieldset disabled={busy || loading} className="publishing-chapter">
          <div className="admin-form-row">
            <label>
              所属课程
              <select
                required
                value={form.packId}
                onChange={(e) => setForm({ ...form, packId: e.target.value })}
              >
                <option value="">选择课程</option>
                {packs.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                  </option>
                ))}
              </select>
            </label>
            <label>
              编入阶段
              <select
                value={form.phase}
                onChange={(e) =>
                  setForm({ ...form, phase: Number(e.target.value) })
                }
              >
                <option value={0}>不编入 AI OPC</option>
                {OPC_PHASES.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label>
            章节标题
            <input
              required
              minLength={2}
              maxLength={120}
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder="例如：开发 Web 产品"
            />
          </label>
          <label>
            章节简介
            <textarea
              rows={2}
              maxLength={3000}
              value={form.summary}
              onChange={(e) => setForm({ ...form, summary: e.target.value })}
            />
          </label>
          <div className="admin-form-row">
            <label>
              排序
              <input
                type="number"
                min={0}
                max={100000}
                required
                value={form.sortOrder}
                onChange={(e) =>
                  setForm({ ...form, sortOrder: e.target.value })
                }
              />
            </label>
            <label>
              发布状态
              <select
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value })}
              >
                <option value="draft">草稿</option>
                <option value="published">发布（资料仍需单独发布）</option>
                <option value="archived">归档</option>
              </select>
            </label>
          </div>
          <button className="admin-primary" disabled={busy || loading}>
            <Plus size={16} />
            {form.id ? "保存章节" : "创建章节"}
          </button>
          {form.id && <button type="button" className="admin-opc-edit" onClick={() => { if (canDiscard()) resetForm(newChapter); }}>取消编辑，返回新增</button>}
          </fieldset>
        </form>
      </section>
    </>
  );
}
