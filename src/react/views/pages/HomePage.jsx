import {openCleaningPractice} from '../../controllers/intent.controller.js';
import {TRACKS} from '../../models/catalogue.model.js';
import {navigate} from '../../controllers/router.controller.js';

function Tracks(){
 return <div className="tr-tracks">{TRACKS.map(track=><article className="tr-track" key={track.id}>
  <header><span className="tr-track-mark">{track.mark}</span><div><span className="eyebrow">{track.eyebrow}</span><h3>{track.title}</h3></div></header>
  <ul>{track.items.map(item=><li key={item.name}><div><strong>{item.name}</strong><small>{item.detail}</small></div><button type="button" aria-label={item.label} onClick={()=>navigate(item.to)}>Start →</button></li>)}</ul>
  {track.all&&<button type="button" className="tr-track-all" onClick={()=>navigate(track.all.to)}>{track.all.label}</button>}
 </article>)}</div>;
}

export function HomePage(){
 return <section id="home" className="tr-home">
<div className="tr-hero">
 <div className="tr-hero-copy">
  <span className="eyebrow">TRAINING &amp; SIMULATION</span>
  <h1>Practise on the machine<br/>before you touch it<span>.</span></h1>
  <p>3D simulations for Soft and Hard Services teams. Look inside each machine, run it safely, then rehearse its maintenance step by step &mdash; guided by voice, step by step.</p>
  <div className="tr-actions"><button type="button" id="home-machine" className="tr-primary" onClick={()=>navigate({page:'module',machine:'junior-103'})}>Start your first simulation <span>↗</span></button><button type="button" id="home-maintenance" className="tr-secondary" onClick={()=>navigate({page:'soft-checklist',machine:'junior-103'})}>Practise a maintenance task →</button></div>
  <ul className="tr-facts"><li><b>9</b> machines in 3D</li><li><b>2</b> service lines</li><li>Voice guide · English &amp; Hinglish</li></ul>
 </div>
 <div className="tr-console" aria-hidden="true">
  <div className="tr-console-head"><span><i className="tr-live"></i>SIMULATION · JUNIOR 103</span><b>Step 2 of 4</b></div>
  <ol className="tr-console-steps">
   <li className="done"><i>✓</i><span>Explore</span><small>View inside, point to each part</small></li>
   <li className="now"><i>2</i><span>Operate</span><small>Connect, switch on, watch the dust reach the bag</small></li>
   <li><i>3</i><span>Maintain</span><small>Wash the filter: watch it, then do it yourself</small></li>
   <li><i>4</i><span>Check</span><small>Spot the defect and choose the safe response</small></li>
  </ol>
  <div className="tr-console-bar"><span></span></div>
  <div className="tr-console-foot"><span>Isolate before maintenance</span><span>Guide speaking</span></div>
 </div>
</div>

<div className="tr-heading"><div><span className="eyebrow">HOW A TRAINING SESSION WORKS</span><h2>Learn it. Run it. Maintain it.</h2></div><p>Every machine follows the same four steps, so a new starter always knows what comes next.</p></div>
<ol className="tr-flow">
 <li><i>01</i><h3>Explore</h3><p>Open the machine out in 3D. Point at any part to see its name and what it does.</p></li>
 <li><i>02</i><h3>Operate</h3><p>Connect, switch on and watch it work: dust into the bag, water into the tank.</p></li>
 <li><i>03</i><h3>Practise</h3><p>Watch a demonstration of the maintenance task, then do each step yourself.</p></li>
 <li><i>04</i><h3>Check</h3><p>Find the visible defect and choose the safe response: keep it out of use and report it.</p></li>
</ol>

<div className="tr-heading"><div><span className="eyebrow">TRAINING PROGRAMMES</span><h2>Choose your track.</h2></div><p>Start with the machine you use on site. Each one opens on the same simple screen.</p></div>
<Tracks/>

<div className="tr-heading"><div><span className="eyebrow">SIMULATION TOOLS</span><h2>Built for practice, not just viewing.</h2></div></div>
<div className="tr-tools">
 <article><span className="tr-tool-icon" aria-hidden="true">◉</span><h3>Guided by voice</h3><p>One Guide walks through each machine: View inside, then Start the machine. English or Hinglish.</p></article>
 <article><span className="tr-tool-icon" aria-hidden="true">☑</span><h3>Hands-on practice</h3><p>Watch each maintenance step, then do it yourself with the mouse or touch. The voice reads the checklist and tells you the step to do.</p><button type="button" id="home-practice" onClick={()=>navigate({page:'soft-checklist',machine:'junior-103'})}>Try a maintenance task →</button></article>
 <article><span className="tr-tool-icon" aria-hidden="true">↝</span><h3>Cause and effect</h3><p>Switch the floor from tiles to carpet and watch the pickup change. Watch the scrubber clean a dirty floor lane by lane.</p><button type="button" id="home-cleaning" onClick={openCleaningPractice}>Try floor cleaning →</button></article>
 <article><span className="tr-tool-icon" aria-hidden="true">⚠</span><h3>Safe by design</h3><p>Machines open isolated, and every maintenance task starts with switch off and unplug. Mistakes point back to the checklist.</p></article>
</div>

<div className="academy-note"><strong>Understand before you operate.</strong><span>These are conceptual training exercises. Follow the correct equipment manual, your site procedures and the limits of your training.</span></div>
</section>;
}
