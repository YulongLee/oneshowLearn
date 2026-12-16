import {rows} from './db.mjs';
import {publicGuideIssue} from './community-definition.mjs';
import {guideLibrary} from './guide-library.mjs';
import {documentMetadata,publicCoursePath,plainText} from './public-seo-model.mjs';

// Only the explicitly public published snapshot is eligible. Never project a
// draft, cover URL, settings record, member group or private resource.
function publishedArticles() {
  const articles=rows(`SELECT id,published_at,
      json_extract(published_json,'$.title') AS title,
      json_extract(published_json,'$.category') AS category,
      json_extract(published_json,'$.summary') AS summary,
      json_extract(published_json,'$.body') AS body
    FROM community_records
    WHERE kind='article' AND archived=0 AND published_at IS NOT NULL
      AND CASE WHEN json_valid(published_json) THEN json_type(published_json,'$.publicGuide')='true' ELSE 0 END
    ORDER BY published_at DESC,id DESC`);
  return articles.filter(article=>!publicGuideIssue(article)).map(({id,published_at,title,category,summary,body})=>({
    slug:'article-'+id,publishedAt:published_at,title,category,summary,body
  }));
}

const overview=({slug,title,summary,category,publishedAt})=>({slug,title,summary,category,publishedAt});
export function listPublicGuides() {
  return [...guideLibrary,...publishedArticles()].map(overview);
}

export function loadGuidePage(route,courses) {
  const library=[...guideLibrary,...publishedArticles()];
  const course=courses.find(c=>c.slug==='ai-opc-product-company');
  const coursePath=course?publicCoursePath(course.slug):null;
  if(route.kind==='guides')return {kind:'guides',guides:library.map(overview),coursePath};
  const current=library.findIndex(g=>g.slug===route.slug);
  if(current<0)throw Object.assign(new Error('未找到公开指南'),{status:404});
  const guide=library[current];
  const next=[...library.slice(current+1),...library.slice(0,current)];
  const related=guide.publishedAt?next.filter(g=>g.category===guide.category):[];
  return {kind:'guide',guide,coursePath,related:[...new Set([...related,...next])].slice(0,2).map(overview)};
}

export function guideMetadata(route,data,assets) {
  const {guide,guides}=data;
  const page=guide?{...route,title:guide.title+'｜OneShowLearn',description:plainText(guide.summary,160)}:route;
  const meta=documentMetadata(page,data,assets);
  const {origin,canonical}=route;
  const graph=meta.schema['@graph'];
  const crumbs=[['首页',origin+'/'],['学习指南',origin+'/guides']];
  if(guide){
    crumbs.push([guide.title,canonical]);
    meta.ogType='article';
    graph.push({'@type':'Article','@id':canonical+'#article',url:canonical,
      headline:guide.title,description:meta.description,inLanguage:'zh-CN',
      author:{'@id':origin+'/#organization'},publisher:{'@id':origin+'/#organization'},
      mainEntityOfPage:{'@id':canonical+'#webpage'},
      ...(guide.publishedAt?{datePublished:guide.publishedAt}:{})});
  }else{
    graph.push({'@type':'ItemList',itemListElement:guides.map(({slug,title},i)=>({
      '@type':'ListItem',position:i+1,name:title,url:origin+'/guides/'+slug
    }))});
  }
  graph.push({'@type':'BreadcrumbList',itemListElement:crumbs.map(([name,item],i)=>({
    '@type':'ListItem',position:i+1,name,item
  }))});
  return meta;
}
