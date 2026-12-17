import { Route, Routes } from 'react-router-dom'

function App() {
  return (
    <Routes>
      <Route
        path="*"
        element={
          <main>
            <h1>CARAMeL</h1>
            <p>Work in progress.</p>
          </main>
        }
      />
    </Routes>
  )
}

export default App
