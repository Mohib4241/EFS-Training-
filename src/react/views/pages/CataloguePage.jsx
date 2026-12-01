import {catalogueCards} from '../../models/catalogue.model.js';
import {navigate} from '../../controllers/router.controller.js';

export function CataloguePage({inspection}){
 return <section id="catalogue">
  <div className="eyebrow">HARD SERVICES</div>
  <h1>{inspection?'Maintenance learning':'Hard Services equipment'}</h1>
  <div className="hl-catalogue">{catalogueCards(inspection).map(card=><article key={card.id}>
   <span className="hl-catalogue-symbol">{card.symbol}</span><h2>{card.name}</h2><strong>{card.brand}</strong><p>{card.body}</p><small>{card.count}</small>
   {inspection?<div className="hl-checklist-links">{card.links.map(link=><button type="button" key={link.label} onClick={()=>navigate(link.to)}>{link.label}</button>)}</div>:<button type="button" onClick={()=>navigate(card.links[0].to)}>{card.links[0].label}</button>}
  </article>)}</div>
 </section>;
}
