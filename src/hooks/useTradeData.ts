import { useEffect, useCallback, useMemo } from 'react';
import { useTradeStore } from '@/store/useTradeStore';
import { tradeService } from '@/services/tradeService';

export const useTradeData = (accountIds: string[]) => {
  const { trades, loading, error, setTrades, setLoading, setError } = useTradeStore();
  const accountIdsKey = useMemo(() => accountIds.join(','), [accountIds]);

  const fetchTrades = useCallback(async () => {
    const ids = accountIdsKey ? accountIdsKey.split(',').filter(Boolean) : [];
    if (ids.length === 0) {
      setTrades([]);
      return;
    }
    
    try {
      setLoading(true);
      setError(null);
      const fetchedTrades = await tradeService.fetchTradesForAccounts(ids);
      setTrades(fetchedTrades);
    } catch (err: any) {
      setError(err.message || "Failed to fetch trades");
    } finally {
      setLoading(false);
    }
  }, [accountIdsKey, setTrades, setLoading, setError]);

  useEffect(() => {
    fetchTrades();
  }, [fetchTrades]);

  return { trades, loading, error, refetch: fetchTrades };
};
