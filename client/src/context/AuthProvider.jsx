import { useEffect, useMemo, useState } from 'react'
import { apiRequest } from '../services/api'
import { AuthContext } from './AuthContext'

function readStoredUser() {
  if (!localStorage.getItem('festival_token')) return null
  try {
    return JSON.parse(localStorage.getItem('festival_user')) || null
  } catch {
    return null
  }
}

export default function AuthProvider({ children }) {
  const [user, setUser] = useState(readStoredUser)
  const [isLoading, setIsLoading] = useState(
    () => Boolean(localStorage.getItem('festival_token')),
  )

  useEffect(() => {
    const token = localStorage.getItem('festival_token')

    if (!token) {
      localStorage.removeItem('festival_user')
      return
    }

    apiRequest('/auth/me')
      .then((profile) => {
        localStorage.setItem('festival_user', JSON.stringify(profile))
        setUser(profile)
      })
      .catch((error) => {
        if (error.status === 401) {
          localStorage.removeItem('festival_token')
          localStorage.removeItem('festival_user')
          setUser(null)
        }
      })
      .finally(() => setIsLoading(false))
  }, [])

  const signIn = async (email, password) => {
    const data = await apiRequest('/auth/sign-in', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    })
    localStorage.setItem('festival_token', data.token)
    localStorage.setItem('festival_user', JSON.stringify(data.user))
    setUser(data.user)
    return data.user
  }

  const register = async (form) => {
    const data = await apiRequest('/auth/register', {
      method: 'POST',
      body: JSON.stringify(form),
    })
    localStorage.setItem('festival_token', data.token)
    localStorage.setItem('festival_user', JSON.stringify(data.user))
    setUser(data.user)
    return data.user
  }

  const signOut = async () => {
    let logoutError
    try {
      if (localStorage.getItem('festival_token')) {
        await apiRequest('/auth/logout', { method: 'POST' })
      }
    } catch {
      logoutError = new Error(
        'Signed out on this device, but server logout could not be confirmed. Existing tokens may remain valid until expiry.',
      )
    } finally {
      localStorage.removeItem('festival_token')
      localStorage.removeItem('festival_user')
      setUser(null)
    }
    if (logoutError) throw logoutError
  }

  const updateUser = (nextUser) => {
    localStorage.setItem('festival_user', JSON.stringify(nextUser))
    setUser(nextUser)
  }

  const value = useMemo(
    () => ({ user, isLoading, signIn, register, signOut, updateUser }),
    [user, isLoading],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
