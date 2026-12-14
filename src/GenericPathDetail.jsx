import {useEffect, useState} from "react";
import {ArrowLeft, BracketsCurly, CaretRight, ChartLineUp, Clock, Cube, Package, Path, Robot, Sparkle, Target} from "@phosphor-icons/react";
import {api, money} from "./api.js";

const pathIconMap = {
  "ai-tools": Sparkle,
  "ai-coding": BracketsCurly,
  "ai-agent": Robot,
  "ai-workflow": Path,
  "ai-product": Cube,
  "ai-growth": ChartLineUp,
};
const pathColorMap = {
  "ai-tools": "violet",
  "ai-coding": "blue",
  "ai-agent": "orange",
  "ai-workflow": "green",
  "ai-product": "coral",
  "ai-growth": "purple",
};

function IconBadge({ icon: Icon, color = "violet", size = 22 }) {
  return (
    <span className={`feature-icon ${color}`}>
      <Icon size={size} weight="duotone" />
    </span>
  );
}

export default function GenericPathDetail({ slug, navigate }) {
  const [path, setPath] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    api(`/catalog/paths/${slug}`)
      .then(setPath)
      .catch((e) => setError(e.message));
  }, [slug]);
  if (error)
    return (
      <div className="empty-state">
        <h3>{error}</h3>
        <button className="black-button" onClick={() => navigate("/paths")}>
          返回实战路径
        </button>
      </div>
    );
  if (!path)
    return (
      <div className="empty-state">
        <p>正在加载学习路径…</p>
      </div>
    );
  const Icon = pathIconMap[path.slug] || Sparkle;
  return (
    <>
      <button className="back-link" onClick={() => navigate("/paths")}>
        <ArrowLeft size={16} /> 返回实战路径
      </button>
      <div className="path-detail-header">
        <div className="path-title">
          <IconBadge icon={Icon} color={pathColorMap[path.slug]} size={28} />
          <div>
            <span className="page-kicker">项目驱动实战路径</span>
            <h2>{path.title}</h2>
            <p>{path.description}</p>
          </div>
        </div>
        <div className="path-promise">
          <p>选择一个可交付成果明确的项目包，从实践开始掌握能力。</p>
          <span>
            <Target size={18} /> 文档为主，配套工具、任务与短视频
          </span>
        </div>
      </div>
      <section className="surface path-pack-catalog">
        <div className="section-row">
          <h3>项目包</h3>
          <small>{path.packs.length} 个可选项目</small>
        </div>
        {path.packs.map((pack, index) => (
          <button
            className="milestone"
            key={pack.id}
            onClick={() => navigate(`/packs/${pack.slug}`)}
          >
            <span className="milestone-number">{index + 1}</span>
            <IconBadge icon={Cube} color={pathColorMap[path.slug]} />
            <div className="milestone-copy">
              <h3>{pack.title}</h3>
              <p>{pack.description}</p>
              <div>
                <span>
                  <Target size={15} />
                  <small>交付成果</small>
                  <b>{pack.deliverable}</b>
                </span>
                <span>
                  <Clock size={15} />
                  <small>预计投入</small>
                  <b>{Math.ceil(pack.estimated_minutes / 60)} 小时</b>
                </span>
                <span>
                  <Package size={15} />
                  <small>项目包价格</small>
                  <b>{money(pack.product_price_cents || pack.price_cents)}</b>
                </span>
              </div>
            </div>
            <CaretRight size={20} />
          </button>
        ))}
      </section>
    </>
  );
}
