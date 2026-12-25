// Positive canonical source evidence; never substitute for a package or field test.
import {execFileSync} from 'node:child_process';
import {checkProductEvidence} from '../scripts/product-delivery.mjs';
const repo='tyRant-yun/AskSolver';
const sha=x=>typeof x==='string'&&/^[0-9a-f]{40}$/.test(x);
const sameRepo=x=>typeof x==='string'&&x.toLowerCase()===repo.toLowerCase();
const require=(v,m)=>{if(!v)throw Error('Release CI evidence: '+m);};
export function verifiedReleaseCI(head,tree,api,prView){
 require(sha(head)&&sha(tree),'exact clean packaged commit and tree required');
 require(api('git/ref/heads/main')?.object?.sha===head,'candidate is not canonical main');
 require(api('git/commits/'+head)?.tree?.sha===tree,'canonical main differs from local tree');
 const rows=api('commits/'+head+'/pulls');
 require(Array.isArray(rows),'missing source pull request association');
 const matches=rows.filter(p=>p?.merge_commit_sha===head&&p.merged_at&&p.base?.ref==='main'&&sameRepo(p.base?.repo?.full_name));
 require(matches.length===1&&Number.isInteger(matches[0].number)&&sha(matches[0].head?.sha),'missing exact unambiguous merged source PR');
 const m=matches[0],pr=prView(m.number);
 require(pr?.state==='MERGED'&&pr.baseRefName==='main'&&pr.mergeCommit?.oid===head&&pr.headRefOid===m.head.sha&&Array.isArray(pr.statusCheckRollup),'source pull request identity changed');
 require(api('git/commits/'+m.head.sha)?.tree?.sha===tree,'tested PR tree differs from release tree');
 checkProductEvidence(pr.statusCheckRollup,m.head.sha,api);
 return {mergeCommit:head,tree,pr:m.number,testedCommit:m.head.sha,canonicalWorkflow:'product-snapshot-and-delivery'};
}
export function readReleaseCI(head,tree){
 const gh=(...args)=>JSON.parse(execFileSync('gh',args,{encoding:'utf8',timeout:40_000}));
 return verifiedReleaseCI(head,tree,p=>gh('api','repos/'+repo+'/'+p),
  n=>gh('pr','view',String(n),'--repo',repo,'--json','state,baseRefName,headRefOid,mergeCommit,statusCheckRollup'));
}
