// One broken page must not blank the whole academy.
import {Component} from 'react';
export class ErrorBoundary extends Component{
 state={failed:false};
 static getDerivedStateFromError(){return {failed:true};}
 componentDidCatch(error){console.error('Page failed to render:',error);}
 render(){
  if(!this.state.failed)return this.props.children;
  return <div className="lab-error" role="alert"><p>This page could not be shown. Check your connection, then reload.</p><button type="button" onClick={()=>location.reload()}>Reload page</button></div>;
 }
}
