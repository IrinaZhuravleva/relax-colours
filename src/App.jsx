import { useState } from 'react';
import Balatro from './Balatro/Balatro.jsx';
import ColorPicker from './ColorPicker/ColorPicker.jsx';
import Drawer from './Drawer/Drawer.jsx';
import SavedPairs from './SavedPairs/SavedPairs.jsx';

export default function App() {
  // initial values are the component's default colors
  const [color1, setColor1] = useState('#de443b');
  const [color2, setColor2] = useState('#006bb4');

  return (
    <main className="screen">
      <Balatro color1={color1} color2={color2} />
      <Drawer label="Color settings" arrowColor={color2}>
        <ColorPicker label="Color 1" value={color1} onChange={setColor1} />
        <ColorPicker label="Color 2" value={color2} onChange={setColor2} />
        <SavedPairs
          color1={color1}
          color2={color2}
          onApply={(pair) => {
            setColor1(pair.color1);
            setColor2(pair.color2);
          }}
        />
      </Drawer>
    </main>
  );
}
