import {useState} from 'react';
import {ArrowRight, CaretRight, BookOpenText, NotePencil, Cube} from '@phosphor-icons/react';
import {SeoLink} from './SeoLink.jsx';

// Illustrative exercises, not lesson availability or published student outcomes.
// Visual adaptation: Unslop by Damir Sokolovsky (CC BY 4.0), https://heydamir.design/unslop.
const exercises=[
 ['1.3','产品机会筛选','20 个产品想法，先做哪一个？',['20 个想法','3 个候选','1 个方向'],'按需求频次和付费意愿筛出 3 个想法，再比较开发和获客难度，选出 1 个去验证。','填写一份产品机会筛选表'],
 ['2.2','AI 开发方法论','怎样让 Codex 做对第一版？',['描述需求','拆解任务','逐项验收'],'先写明用户要完成的动作，再拆成小任务。为每个任务写一条能实际检查的验收标准。','写出第一版开发任务清单'],
 ['3.3','正式部署','怎样把本地项目放到网上？',['本地项目','服务器','公开访问'],'梳理环境变量和构建步骤，把应用部署到服务器，再用另一台设备检查能否正常打开。','列出部署和回滚步骤'],
 ['4.3','订单与权益','付款之后，怎么开通对应权益？',['创建订单','确认支付','开通权益'],'把订单、支付与权益分开记录。检查付款成功时能否正确开通，重复通知会不会多发一次。','画出订单与权益流程图'],
 ['5.2','增长漏斗','用户在哪一步离开了？',['访问','激活','留存'],'先定义产品里最重要的动作，再标记访问、首次使用和再次使用三个环节，找出需要改进的一步。','画出产品的增长漏斗']
];
const shortNames=['选方向','开发','上线','收款','增长'];

function Tile({x,y,size,depth=8,tone=0,children}) {
  const half=size/2,corner=size*.26;
  return <g transform={`translate(${x} ${y})`} strokeLinejoin="round" strokeWidth="1.2" stroke={['#aba1d9','#9883ef','#8056e8'][tone]}>
    <path fill="#c6b8f8" d={`M-${half} 0v${depth}L0 ${corner+depth}l${half} -${corner}V0Z`}/>
    <path fill={['#e3defa','#c9bbfd','#aa8afc'][tone]} d={`M-${half} 0L0 -${corner}L${half} 0L0 ${corner}Z`}/>
    <path d={`M0 ${corner}v${depth}`}/>{children}
  </g>;
}

function Diagram({index,labels}) {
  const code=<path d="M-13 -8l-14 7 14 7M13 -6l14 7-14 7M7 -13L-7 13" strokeWidth="3"/>;
  return <div className="studio-diagram">
    <svg aria-hidden="true" viewBox="0 0 552 125" fill="none" stroke="#8677c0">
      {[150,336].map(x=><g key={x} transform={`translate(${x} 62)`} strokeWidth="1.7">
        <path d="M1 0h62" strokeDasharray="4 4"/><path d="M57 -5l6 5-6 5"/>
      </g>)}
      {index===0?Array.from({length:20},(_,n)=>{
        const i=Math.floor(n/4),j=n%4,selected=[6,12,19].includes(n);
        return <Tile key={n} x={83+(j-i)*14} y={32+(i+j)*8-(selected?7:0)} size={24} depth={selected?11:5} tone={selected?2:0}/>;
      }):<Tile x={78} y={60} size={102}>{index===2?code:<path d="M-22 -3l19 -10m-10 15l29-15M-4 7l29-15M5 12l13-7" strokeWidth="3"/>}</Tile>}
      {[0,1,2].map(i=><Tile key={i} x={276} y={87-i*26} size={index===4?66+22*i:96} tone={i===2?2:1}>{i===2&&index===1&&code}</Tile>)}
      <Tile x={474} y={57} size={112} tone={2}>
        <path stroke="#321769" strokeWidth="5" strokeLinecap="round" d={index===4?'M-18 -3v9M-6 -7v13M6 -12V6M18 -16V6':'M-18 -2l15 8 23-12'}/>
      </Tile>
    </svg>
    {labels.map(text=><span key={text}>{text}</span>)}
  </div>;
}

export function PracticePreview({phases,course,scrollTo}) {
  const [index,select]=useState(0);
  const [num,title,question,labels,task,result]=exercises[index];
  return <section id="preview" tabIndex={-1} className="studio-preview sales-container" aria-labelledby="studio-heading">
    <div className="sales-section-head">
      <h2 id="studio-heading">{course?.chapterCount===5?'五章实战':'课程实战'}，从想法到上线</h2>
      <SeoLink href={course?.lessonCount?'#studio-outline':'#roadmap'} navigate={href=>scrollTo(href.slice(1))}>{course?.lessonCount?`查看全部 ${course.lessonCount} 节`:'查看课程体系'}<ArrowRight size={17}/></SeoLink>
    </div>
    <div className="studio-grid">
      <div className="studio-steps" role="group" aria-label="切换章节练习">
        {phases.map(({title},i)=><button key={title} aria-pressed={i===index} onClick={()=>select(i)}>
          <span>0{i+1}</span><b>{title}</b><small>{shortNames[i]}</small><ArrowRight size={20}/>
        </button>)}
      </div>
      <article className="studio-sample">
        <header>
          <BookOpenText size={19}/><span>{num} {title}</span>练习示例
          <button aria-label="上一章预览" onClick={()=>select((index+4)%5)}><CaretRight size={18}/></button>
          <button aria-label="下一章预览" onClick={()=>select((index+1)%5)}><CaretRight size={18}/></button>
        </header>
        <div className="studio-sheet" aria-live="polite" aria-atomic="true">
          <h3>{question}</h3><Diagram index={index} labels={labels}/><p>{task}</p>
          <div><NotePencil size={18}/>动手练习<strong>{result}</strong></div>
        </div>
      </article>
    </div>
  </section>;
}

// Only render lessons for the offered pack. Navigation remains subject to normal access checks.
export function CourseOutline({course,entry,go}) {
  if(!course)return null;
  const chapters=entry.chapters?.filter(item=>item.pack_id===course.course.id)||[];
  const lessons=entry.lessons?.filter(item=>item.kind==='course'&&item.owner_id===course.course.id)||[];
  if(!lessons.length||!chapters.length)return <div id="studio-outline" tabIndex={-1}><SeoLink href="/opc" navigate={go}>查看课程目录</SeoLink></div>;
  return <div className="studio-outline" id="studio-outline" tabIndex={-1}>
    <h3>完整课程目录</h3>
    <div>{chapters.map(chapter=>{
      const items=lessons.filter(item=>item.chapter_id===chapter.id);
      if(!items.length)return null;
      return <details key={chapter.id}>
        <summary>{chapter.title}<span>{items.length} 节</span><CaretRight size={16}/></summary>
        {items.map(item=><SeoLink key={item.id} id={'studio-lesson-'+item.id} href={item.locked!==false?'/course-offer?course='+encodeURIComponent(course.course.slug):'/learn/'+encodeURIComponent(course.course.slug)+'/lessons/'+item.id} navigate={go}>
          {item.title}<small>{item.locked!==false?'查看课程':item.is_preview?'免费试看':'去学习'}</small>
        </SeoLink>)}
      </details>;
    })}</div>
  </div>;
}

const samples=[
 ['需求拆解','帮求职者找出回答里的遗漏',['用户：刚结束一场面试的求职者','输入：面试题和自己的原回答','输出：遗漏的要点和下一次练习方向']],
 ['原型示例','说说你最近负责的项目',['我的回答：我做了订单列表的性能优化。','复盘建议：补上卡顿的原因和改动前后的对比。','下次练习：用一句话说明怎样验证效果。']],
 ['验收清单','一次复盘可以顺利完成吗？',['没有填回答时，提示补充，不发起请求。','提交后，能对照原回答阅读反馈。','请求失败时保留输入，可以重新提交。']]
];
const stages=['拆需求','做原型','验收'];
export function ProjectSample() {
  const [step,choose]=useState(0);
  const [label,subject,rows]=samples[step];
  return <div className="studio-case">
    <div><span>实战示例 · 从需求到验收</span><h3>做一个 AI 面试助手</h3>
      <p>很多人面试后想不起自己哪里没讲清楚。第一版只解决这一个问题：输入一道题和自己的回答，看看还能补充什么。</p>
      <div role="group" aria-label="切换项目步骤">{stages.map((text,i)=><button key={text} aria-pressed={i===step} onClick={()=>choose(i)}>{text}</button>)}</div>
    </div>
    <div aria-live="polite"><span><Cube size={18}/> {label}</span><h4>{subject}</h4>
      {rows.map((text,i)=><p key={text}><small>0{i+1}</small>{text}</p>)}
    </div>
  </div>;
}
