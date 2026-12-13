import React from 'react';
import {Composition,registerRoot} from 'remotion';
import {Proof} from './Proof';

const Root=()=> <>
  <Composition id="Riverline" component={Proof} defaultProps={{voice:'Serena' as const}} width={1920} height={1080} fps={30} durationInFrames={348}/>
  <Composition id="RiverlineFu" component={Proof} defaultProps={{voice:'Uncle_Fu' as const}} width={1920} height={1080} fps={30} durationInFrames={348}/>
</>;
registerRoot(Root);
