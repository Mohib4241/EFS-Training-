// View: the place on the page an equipment screen is shown in. React owns this element and nothing inside it.
import {useEquipmentScreen} from '../../controllers/screen.controller.js';

export default function EquipmentScreen({route}){
 return <div className="screen-host" ref={useEquipmentScreen(route)}/>;
}
