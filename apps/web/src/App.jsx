import { Routes, Route } from 'react-router-dom';
import Placeholder from './pages/Placeholder.jsx';
import NotFound from './pages/NotFound.jsx';

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Placeholder />} />
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
