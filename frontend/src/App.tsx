// Router for the console and the public verifier (SPEC §17.1)
import { createBrowserRouter, RouterProvider } from 'react-router';
import { Login } from './routes/Login.tsx';
import { Register } from './routes/Register.tsx';
import { NewCase } from './routes/NewCase.tsx';
import { CaseDetail } from './routes/CaseDetail.tsx';
import { Capture } from './routes/Capture.tsx';
import { Seal } from './routes/Seal.tsx';
import { Verify } from './routes/Verify.tsx';

const router = createBrowserRouter([
  { path: '/login', element: <Login /> },
  { path: '/', element: <Register /> },
  { path: '/cases/new', element: <NewCase /> },
  { path: '/cases/:id', element: <CaseDetail /> },
  { path: '/cases/:id/capture', element: <Capture /> },
  { path: '/seals/:id', element: <Seal /> },
  { path: '/verify', element: <Verify /> },
]);

export function App() {
  return <RouterProvider router={router} />;
}
