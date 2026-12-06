import { useEffect, useState } from 'react'
import { supabase } from './supabase'
import { useApp } from './state'

/** Features this person is provisioned for. Screens use it to show or hide modules; the database enforces the same rule. */
export function useFeatures() {
  const { session } = useApp()
  const [features, setFeatures] = useState<string[]>([])
  useEffect(() => {
    if (!session) { setFeatures([]); return }
    let live = true
    supabase.rpc('my_features').then(({ data }) => { if (live) setFeatures((data ?? []) as string[]) })
    return () => { live = false }
  }, [session])
  return { has: (key: string) => features.includes(key), features }
}
