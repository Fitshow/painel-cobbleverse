import { useState } from 'react'
import { RouterProvider } from 'react-router'

import { ProvedorToasts } from '../shared/ui'

import { criarRoteador } from './roteador'

export function App() {
  const [roteador] = useState(criarRoteador)
  return (
    <ProvedorToasts>
      <RouterProvider router={roteador} />
    </ProvedorToasts>
  )
}
