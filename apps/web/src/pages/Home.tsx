import { useHealth } from '../lib/useHealth';

export function Home() {
  const { data, isError } = useHealth();
  const isConnected = Boolean(data) && !isError;

  return (
    <div className="p-4">
      <h1 className="text-xl font-bold">Eat2Goal</h1>
      <span
        className={`mt-3 inline-flex items-center rounded-full px-3 py-1 text-sm font-medium ${
          isConnected ? 'bg-primary-tint text-primary' : 'bg-danger/10 text-danger'
        }`}
      >
        {isConnected ? 'API connected' : 'API not reachable'}
      </span>
    </div>
  );
}
