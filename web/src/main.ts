import './styles/tokens.css';
import './styles/base.css';
import { createMap } from './map/createMap';

const mapEl = document.getElementById('map');
if (mapEl) {
  createMap(mapEl);
}
