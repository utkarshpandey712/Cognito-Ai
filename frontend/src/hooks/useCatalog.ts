import { fetchModels } from '../lib/api';
import { useApp } from '../store/useApp';

export async function loadCatalog(force = false) {
  const s = useApp.getState();
  s.setCatalogState({ loading: true, error: null });
  try {
    s.setCatalog(await fetchModels(force));
  } catch (e) {
    s.setCatalogState({ loading: false, error: e instanceof TypeError ? 'Backend offline — start the API on port 8000.' : (e as Error).message });
  }
}
