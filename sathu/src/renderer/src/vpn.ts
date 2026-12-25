import { useCallback, useEffect, useRef, useState } from 'react'
import type { VpnInfo } from '../../shared/api'
import { errorText } from './notices'

export interface VpnsState {
  /** Null until Windows has answered for the first time. */
  list: VpnInfo[] | null
  /** Why the list could not be read. The list is then an old one. */
  problem: string | null
  refresh(): Promise<void>
}

export function useVpns(): VpnsState {
  const [list, setList] = useState<VpnInfo[] | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const reading = useRef<Promise<void> | null>(null)
  const again = useRef(false)

  const refresh = useCallback((): Promise<void> => {
    // An answer that is already on its way may be from before the change, so read once more after it.
    again.current = true
    reading.current ??= (async () => {
      while (again.current) {
        again.current = false
        try {
          setList(await window.sathu.listVpns())
          setProblem(null)
        } catch (err) {
          setProblem(errorText(err))
        }
      }
      reading.current = null
    })()
    return reading.current
  }, [])

  useEffect(() => {
    void refresh()
    const onFocus = (): void => void refresh()
    window.addEventListener('focus', onFocus)
    const stop = window.sathu.onNetworkChanged(onFocus)
    return () => {
      window.removeEventListener('focus', onFocus)
      stop()
    }
  }, [refresh])

  // Nothing tells the app when connecting ends without success.
  useEffect(() => {
    if (!list?.some((vpn) => vpn.state === 'connecting')) return
    const timer = setTimeout(() => void refresh(), 2000)
    return () => clearTimeout(timer)
  }, [list, refresh])

  return { list, problem, refresh }
}

export function vpnSummary({ list, problem }: VpnsState): { text: string; on: boolean } {
  if (problem) return { text: 'อ่านสถานะไม่ได้', on: false }
  if (!list) return { text: 'กำลังอ่านสถานะ', on: false }
  const connected = list.filter((vpn) => vpn.state === 'connected').map((vpn) => vpn.name)
  if (connected.length > 0) return { text: `ต่ออยู่: ${connected.join(', ')}`, on: true }
  return { text: list.some((vpn) => vpn.state === 'connecting') ? 'กำลังต่อ' : 'ไม่ได้ต่อ', on: false }
}
