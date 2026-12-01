import {Fragment} from 'react';
import {Sidebar} from './Sidebar.jsx';

export function AppShell({route,shell,breadcrumb,children}){
 return <>
  <a className="skip" href="#main" onClick={event=>{event.preventDefault();document.getElementById('main').focus();}}>Skip to learning module</a>
  <button type="button" id="nav-backdrop" aria-label="Close navigation" hidden={!shell.narrow||!shell.open} onClick={shell.closeMenu}/>
  <Sidebar route={route} shell={shell}/>
  <div className="app" inert={shell.narrow&&shell.open}>
   <header>
    <button type="button" id="menu" aria-label="Open learning navigation" aria-expanded={shell.open} onClick={shell.toggleMenu}>☰</button>
    <div className="breadcrumb">{breadcrumb.map((part,i)=><Fragment key={i}>{i>0&&<span> / </span>}{i===breadcrumb.length-1&&i>0?<strong>{part}</strong>:part}</Fragment>)}</div>
    <span className="version">EQUIPMENT LAB / 01</span>
   </header>
   <main id="main" tabIndex={-1}>{children}</main>
   <footer className="app-footer"><span>LEARNING ACADEMY</span><span>Learn the parts. Understand the system.</span></footer>
  </div>
 </>;
}
