'use client'
import { useEffect } from 'react'
import { masterApi } from '@/lib/apiService'
import { useStore } from '@/store/appStore'

/**
 * Master Setup lists (states, cities, areas, banks) offered as typing suggestions.
 * Forms still store plain names, so anything not on a list can be typed as before.
 * Lists load once per session; without master.view the request fails and suggestions stay empty.
 */
export const LIST_IDS = { states: 'master-states', cities: 'master-cities', areas: 'master-areas', banks: 'master-banks' } as const

const arr = (r: any, key: string) => (Array.isArray(r) ? r : r?.[key] ?? r?.data ?? [])
const same = (a?: string | null, b?: string | null) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase()
let requested = false

/** Renders the <datalist> elements once per form; inputs point at them with list={LIST_IDS.x}. */
export function MasterLists({ stateName, cityName }: { stateName?: string; cityName?: string }) {
  const { states, cities, areas, banks, setStates, setCities, setAreas, setBanks } = useStore()

  useEffect(() => {
    if (requested) return
    requested = true
    const fill = (have: number, p: () => Promise<any>, key: string, set: (v: any[]) => void) => {
      if (!have) p().then(r => set(arr(r, key))).catch(() => { requested = false })
    }
    fill(states.length, masterApi.getStates, 'states', setStates)
    fill(cities.length, masterApi.getCities, 'cities', setCities)
    fill(areas.length, masterApi.getAreas, 'areas', setAreas)
    fill(banks.length, masterApi.getBanks, 'banks', setBanks)
  }, []) // load once per session

  // Narrow cities to the typed state, and areas to the typed city, when those are on the lists
  const state = states.find(s => same(s.name, stateName))
  const city = cities.find(c => same(c.name, cityName))
  const cityList = state ? cities.filter(c => c.stateId === state.id) : cities
  const areaList = city ? areas.filter(a => a.cityId === city.id) : areas
  return (
    <>
      <datalist id={LIST_IDS.states}>{states.map(s => <option key={s.id} value={s.name} />)}</datalist>
      <datalist id={LIST_IDS.cities}>{cityList.map(c => <option key={c.id} value={c.name} />)}</datalist>
      <datalist id={LIST_IDS.areas}>{areaList.map(a => <option key={a.id} value={a.name}>{a.pincode ?? ''}</option>)}</datalist>
      <datalist id={LIST_IDS.banks}>{banks.map(b => <option key={b.id} value={b.name} />)}</datalist>
    </>
  )
}

/** Lookups against the loaded lists */
export function useMasterLookup() {
  const { cities, areas, banks } = useStore()
  return {
    /** Area matching a typed name (inside the typed city when that city is on the list) */
    findArea: (areaName: string, cityName?: string) => {
      const city = cities.find(c => same(c.name, cityName))
      return areas.find(a => same(a.name, areaName) && (!city || a.cityId === city.id))
    },
    findBank: (bankName: string) => banks.find(b => same(b.name, bankName)),
  }
}

/** Soft check: a typed IFSC that doesn't start with the bank's known prefix (a hint, never blocking). */
export function ifscPrefixHint(bank: { name: string; ifscPrefix?: string } | undefined, ifsc: string) {
  const prefix = bank?.ifscPrefix?.toUpperCase()
  return prefix && ifsc.length >= 4 && !ifsc.toUpperCase().startsWith(prefix)
    ? `${bank!.name} IFSC codes usually start with ${prefix}. Check the code.` : undefined
}
