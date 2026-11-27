import { ref, watch, type Ref } from 'vue'

/** A ref persisted in localStorage (UI preferences that don't belong on the server). */
export function useLocalSetting<T>(key: string, fallback: T): Ref<T> {
  let initial = fallback
  try {
    const raw = localStorage.getItem('mer.' + key)
    if (raw != null) initial = JSON.parse(raw) as T
  } catch {
    /* ignore bad value */
  }
  const r = ref(initial) as Ref<T>
  watch(r, (v) => localStorage.setItem('mer.' + key, JSON.stringify(v)))
  return r
}
