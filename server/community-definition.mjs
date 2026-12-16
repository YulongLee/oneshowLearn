export const COMMUNITY_CATEGORIES = [['all','全部'],['idea','产品机会'],['development','AI 开发'],['launch','上线合规'],['business','商业化'],['growth','运营增长'],['resources','资源分享']];
export const COMMUNITY_SETTINGS = {title:'AI OPC 学习广场',description:'官方精选 AI 产品开发、上线、商业化与增长实战内容',eyebrow:'OneShowLearn 学习社区',tagline:'从想法到上线，和你一起把一个人的产品公司变成现实。',heroImage:'',groupTitle:'加入会员学习群',groupDescription:'和更多 AI OPC 学员一起交流成长',groupInstructions:'使用微信扫描二维码，按群内提示加入。',groupExpiresAt:'',qrUrl:'',groupEnabled:false,groupAudience:'entitled',resourceIds:[]};
export const EMPTY_ARTICLE = {title:'',summary:'',body:'',category:'idea',topic:'',coverUrl:'',pinned:false,recommended:false,publicGuide:false};

const privatePath=/(?:^|[^a-z0-9_-])(?:api\/(?:materials|admin|uploads|attachments|opc\/content|learning\/(?:placements|notes))|uploads(?:-private|-staging)?|(?:packs|projects)\/[\w-]+\/content|(?:opc|learn\/[^\s?#()<>\[\]]{1,512})\/lessons)(?:[/?#\s)>]|$)/i;
const signedParameter=/[?&#;](?:ticket|(?:access[_-]?|refresh[_-]?|id[_-]?|security[_-]?)?token|api[_-]?key|secret|password|authorization|auth[_-]?key|sig|sign|signature|(?:oss|aws)accesskeyid|key-pair-id|q-(?:signature|sign-algorithm|ak)|x-(?:amz|oss|cos|goog)-(?:signature|credential|security-token))=/i;
const userInfo=/\/\/[^/?#\s<>]+@/;

// Apply the same checks to an incoming publication and to its saved snapshot.
// A community-only cover is never part of a public guide.
export function publicGuideIssue(article) {
  if(typeof article?.title!=='string'||article.title.trim().length<2||article.title.length>160) return '请填写学习指南标题（2–160 字）。';
  if(typeof article.summary!=='string'||!article.summary.trim()||article.summary.length>500) return '请为公开指南填写摘要（最多 500 字）。';
  if(typeof article.body!=='string'||article.body.length>100000||!article.body.trim()) return '请填写公开指南正文（最多 10 万字）。';
  if(!COMMUNITY_CATEGORIES.slice(1).some(([id])=>id===article.category)) return '请选择学习指南分类。';

  // Inspect text as well as Markdown destinations: even a non-clickable signed
  // link would leak in HTML. Decode escaped ASCII path/query delimiters first.
  let normalized=[article.title,article.summary,article.body].join('\n');
  const warning='公开指南不能包含私有附件、受限资料地址或访问凭证。请移除相关链接，或仅发布到学习社区。';
  for(let n=0;n<=3;n++){
    // Check user info before decoding too: credentials can contain an encoded
    // slash or question mark that would look like the end of the host later.
    const text=normalized.replace(/\\/g,'/').replace(/[\t\r\u200b-\u200d\ufeff]/g,'');
    if(userInfo.test(text)||signedParameter.test(text)||privatePath.test(text.replace(/\/+/g,'/').replace(/\/\.\//g,'/'))) return warning;
    const decoded=normalized.replace(/%([0-9a-f]{2})/gi,(_,hex)=>String.fromCharCode(parseInt(hex,16)))
      .replace(/&#(x[0-9a-f]{1,6}|\d{1,7});/gi,(_,code)=>String.fromCharCode(code[0].toLowerCase()==='x'?parseInt(code.slice(1),16):Number(code)))
      .replace(/&sol;/gi,'/').replace(/&amp;/gi,'&').replace(/&quest;/gi,'?').replace(/&equals;/gi,'=').replace(/&commat;/gi,'@');
    if(decoded===normalized) break;
    if(n===3) return warning;
    normalized=decoded;
  }
  if(/!\[|<img\b/i.test(article.body)) return '请移除正文中的图片，封面可继续用于社区。';
  if(!/[\p{L}\p{N}]/u.test(article.body.replace(/<[^<>]*>/g,''))) return '请填写可阅读的公开指南正文。';
  return '';
}
