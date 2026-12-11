import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { studyGameSchema, studyManifestSchema,studyPageIndexEntrySchema } from "../../contracts/solver/study-bundle.ts";
import { readStudyBundlePage,displayStudyProvenance } from "../../runtime/engines/study-bundle-reader.ts";
const bytes = (v:unknown)=>Buffer.from(JSON.stringify(v));
const addr=(b:Uint8Array)=>({bytes:b.byteLength,sha256:createHash("sha256").update(b).digest("hex")});
const rootNode={node:0,path:[],kind:"decision",actor:0,actions:[{kind:"check",child:1},{kind:"bet-to",toCbb:100,child:2}]};
const game={format:"riverline-hu-game/1",board:["2c","3d","7h","9s"],potCbb:200,stackCbb:500,minBetCbb:1,rake:"none",
    ranges:[[{combo:"AcAd",weight:1}],[{combo:"KcKd",weight:0.8}]],tree:addr(bytes(rootNode))};
const page={schemaVersion:8,path:[],player:0,counts:[1,1],node:{kind:"decision",board:game.board,terminal:false,player:0,
    actions:["Check","Bet(100)"],chanceCards:[],invested:[0,0]},
    rows:[{index:0,combo:"AcAd",weight:1,compatibleMass:0.8,equity:0.9,ev:50,strategy:[0.5,0.5],actionEv:[40,60]}],
    aggregate:{denominator:0.8,frequencies:[{action:"Check",frequency:0.5},{action:"Bet(100)",frequency:0.5}],classes:[{hand:"AA",probability:1}]}};
const entryFor=(p:unknown)=>{
    const b=bytes(p);
    return {node:0,player:0,block:0,chunk:addr(b),bytes:b.length,offset:0,pageSha256:addr(b).sha256};
};
const manifest={format:"riverline-hu-study/1",producer:{id:"fixture.other-solver",version:"1"},
    origin:{kind:"external-import",sourceFormat:"sample-export",sourceSha256:addr(bytes("raw")).sha256},
    outcome:"complete",game:addr(bytes(game)),pageIndex:addr(bytes(entryFor(page))),nodeCount:3,pageSize:100,
    metrics:"hu-cbb-current-node/1",producerQuality:{metric:"half-nashconv",valueCbb:0.1}};
const read=(p:unknown)=>readStudyBundlePage(manifest,bytes(game),entryFor(p),rootNode,bytes(p));
test("neutral external result opens using the existing schema-8 page, never claiming local quality",()=>{
    assert.deepEqual(read(page),page);
    assert.equal(displayStudyProvenance(studyManifestSchema.parse(manifest)),"external-unverified");
    assert.equal(displayStudyProvenance(studyManifestSchema.parse({...manifest,origin:{kind:"local-solver",engineBuildSha256:addr(bytes("build")).sha256}})),"local-review-required");
});
test("preserve source identity, board/range mapping, immutable bytes and action semantics",()=>{
    assert.throws(()=>readStudyBundlePage(manifest,bytes({...game,potCbb:202}),entryFor(page),rootNode,bytes(page)),/game hash/);
    assert.throws(()=>readStudyBundlePage(manifest,bytes(game),entryFor(page),rootNode,bytes({...page,player:1})),/chunk hash/);
    assert.throws(()=>read({...page,node:{...page.node,board:["2c","3d","7h","8s"]}}),/identity/);
    assert.throws(()=>read({...page,node:{...page.node,actions:["Check","Bet(200)"]}}),/actions disagree/);
    assert.throws(()=>read({...page,rows:[{...page.rows[0],combo:"AdAc"}]}),/combo mismatch/);
    assert.throws(()=>read({...page,rows:[{...page.rows[0],strategy:[0.2,0.2]}]}),/frequencies/);
    assert.throws(()=>read({...page,rows:[{...page.rows[0],ev:null}]}));
    assert.equal(studyManifestSchema.safeParse({...manifest,verified:true}).success,false);
    assert.equal(studyGameSchema.safeParse({...game,ranges:[[{combo:"2cAd",weight:1}],game.ranges[1]]}).success,false);
    assert.equal(studyPageIndexEntrySchema.safeParse({...entryFor(page),offset:1}).success,false);
});
import { readIndexedStudyPage } from "../../runtime/engines/study-bundle-reader.ts";
test("bind the requested page to the producer's authenticated game tree and index",()=>{
    const line=(v:unknown)=>Buffer.concat([bytes(v),Buffer.from("\n")]);
    const tree=line(rootNode);
    const index=line(entryFor(page));
    const g=bytes({...game,tree:addr(tree)});
    const header={...manifest,game:addr(g),pageIndex:addr(index)};
    const key={node:0,player:0 as const,block:0};
    assert.deepEqual(readIndexedStudyPage(header,g,tree,index,key,bytes(page)),page);
    assert.throws(()=>readIndexedStudyPage(header,g,tree,line({...entryFor(page),offset:1}),key,bytes(page)),/index hash/);
    assert.throws(()=>readIndexedStudyPage(header,g,line({...rootNode,actor:1}),index,key,bytes(page)),/tree hash/);
});
