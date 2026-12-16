import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {ArrowRight,ArrowLeft,BookOpenText,Lightbulb,Code,Rocket,ChartLineUp,CreditCard,FileText} from '@phosphor-icons/react';
import {COMMUNITY_CATEGORIES} from '../server/community-definition.mjs';
import {BrandIdentity} from './BrandIdentity.jsx';

const categories=new Map(COMMUNITY_CATEGORIES);
const icons={idea:Lightbulb,development:Code,launch:Rocket,business:CreditCard,growth:ChartLineUp,resources:FileText};

function GuideCard({item,index}){
  const Icon=icons[item.category];
  return <a className="entry" href={'/guides/'+item.slug}>
    <div className="meta"><Icon size={19}/>{categories.get(item.category)}
      {index!=null&&<small>{String(index+1).padStart(2,'0')}</small>}
    </div>
    <h3>{item.title}</h3>
    <p>{item.summary}</p>
    <span className="read">阅读指南 <ArrowRight size={16}/></span>
  </a>;
}

function Index({guides}){
  const series=guides.filter(g=>!g.publishedAt),updates=guides.filter(g=>g.publishedAt);
  return <>
    <header className="hero">
      <div>
        <div className="meta"><BookOpenText size={20}/>公开学习指南</div>
        <h1>AI 产品实战指南</h1>
        <p>跟着一个 AI 面试复盘助手的例子，看看独立开发者如何从一次用户访谈，走到产品上线和第一次定价。</p>
      </div>
      <div className="trail" aria-hidden="true">
        <svg viewBox="0 0 320 120" fill="none"><path d="M36 84H83Q110 84 110 57Q110 32 135 32H183Q208 32 208 57Q208 84 234 84H292" stroke="#9881dc" strokeWidth="2" strokeDasharray="5 5"/></svg>
        <span><Lightbulb/></span><span><Code/></span><span><Rocket/></span>
      </div>
    </header>
    {[[series,'从选题到获客'],[updates,'更多实战文章']].map(([items,title])=>items.length>0&&
      <section key={title}><h2>{title}</h2><div className="entries">
        {items.map((item,index)=><GuideCard key={item.slug} item={item} index={items===series?index:null}/>)}
      </div></section>)}
  </>;
}

// Do not embed remote media, raw HTML or arbitrary account/API destinations.
function GuideLink({href,children}){
  if(/^\/guides(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)?$/.test(href))return <a href={href}>{children}</a>;
  try{
    const url=new URL(href);
    if(url.protocol==='https:'&&!url.username&&!url.password&&!url.search&&
       !/^(?:localhost|.*\.localhost|\[.*\]|\d+(?:\.\d+){3})$/.test(url.hostname)&&
       !/^\/(?:api|uploads|learn|admin|account|packs|projects)(?:\/|$)/i.test(url.pathname))
      return <a href={url.href} rel="noreferrer noopener">{children}</a>;
  }catch{ /* Unusable links remain legible. */ }
  return <span>{children}</span>;
}
const markdown={a:GuideLink,h1:({children})=><h2>{children}</h2>,img:()=>null,
  table:({children})=><div className="table-wrap" tabIndex={0} role="region" aria-label="可横向滚动的表格"><table>{children}</table></div>};

function Article({guide,related}){
  return <>
    <article>
      <nav className="crumb" aria-label="当前位置"><a href="/guides"><ArrowLeft size={16}/>学习指南</a> / {categories.get(guide.category)}</nav>
      <h1>{guide.title}</h1>
      <div className="byline">OneShowAiLab 出品{guide.publishedAt&&<time dateTime={guide.publishedAt}>首发于 {guide.publishedAt.slice(0,10)}</time>}</div>
      <p className="summary">{guide.summary}</p>
      <div className="body"><ReactMarkdown remarkPlugins={[remarkGfm]} skipHtml components={markdown}>{guide.body}</ReactMarkdown></div>
    </article>
    <section className="related"><h2>继续阅读</h2><div className="entries">
      {related.map(item=><GuideCard key={item.slug} item={item}/>)}
    </div></section>
  </>;
}

export function PublicGuides({guide,guides,related,coursePath}){
  return <div className="wrap">
    <header className="bar">
      <a className="brand" aria-label="OneShowLearn 首页" href="/"><BrandIdentity/></a>
      <a href={guide?'/guides':'/'}>{guide?'全部指南':'返回首页'}<ArrowRight size={16}/></a>
    </header>
    <main>
      {guide?<Article guide={guide} related={related}/>:<Index guides={guides}/>}
      {coursePath&&<aside><div><strong>想跟着课程做一遍？</strong><p>对照 AI OPC 课程目录，找到下一步练习。</p></div>
        <a href={coursePath}>查看课程与试听 <ArrowRight size={17}/></a>
      </aside>}
    </main>
    <footer><a href="/">OneShowLearn 首页</a><a href="/guides">学习指南</a><a href="/support">帮助与售后</a></footer>
  </div>;
}
