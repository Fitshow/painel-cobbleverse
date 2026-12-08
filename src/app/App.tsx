import { useState } from 'react'
import { RouterProvider } from 'react-router'

import { criarRoteador } from './roteador'

export function App() {
  const [roteador] = useState(criarRoteador)
  return <RouterProvider router={roteador} />
}
