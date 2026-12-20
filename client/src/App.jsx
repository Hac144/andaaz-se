import { Route, Routes, useLocation } from 'react-router-dom';
import { useEffect } from 'react';
import Layout from './components/Layout.jsx';
import Landing from './pages/Landing.jsx';
import Cookbook from './pages/Cookbook.jsx';
import Record from './pages/Record.jsx';
import RecipePage from './pages/RecipePage.jsx';
import CookingMode from './pages/CookingMode.jsx';
import NotFound from './pages/NotFound.jsx';

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

export default function App() {
  return (
    <>
      <ScrollToTop />
      <Routes>
        {/* Cooking mode is full-screen and has its own chrome. */}
        <Route path="/cook/:id" element={<CookingMode />} />
        <Route element={<Layout />}>
          <Route path="/" element={<Landing />} />
          <Route path="/cookbook" element={<Cookbook />} />
          <Route path="/record" element={<Record />} />
          <Route path="/recipe/:id" element={<RecipePage />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </>
  );
}
