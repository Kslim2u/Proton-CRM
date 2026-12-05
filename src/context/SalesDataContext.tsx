import React, {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  useCallback,
} from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  where,
} from 'firebase/firestore';
import { db, OperationType, handleFirestoreError } from '../lib/firebase';
import { useAuth } from './AuthContext';
import {
  ALL_CAR_MODELS,
  BOOTSTRAPPED_ADMIN_EMAIL,
  Booking,
  CustomCarModel,
  DataScopeFilter,
  Lead,
  Reminder,
  SALES_CAR_MODELS,
  SalesReportEntry,
  Task,
  TradeInRecord,
  VipCustomer,
} from '../types';

export type DataCollectionKey =
  | 'salesReports'
  | 'vipCustomers'
  | 'leads'
  | 'bookings'
  | 'tasks'
  | 'reminders'
  | 'carModels'
  | 'tradeIns';

const ALL_COLLECTION_KEYS: DataCollectionKey[] = [
  'salesReports',
  'vipCustomers',
  'leads',
  'bookings',
  'tasks',
  'reminders',
  'carModels',
  'tradeIns',
];

const DASHBOARD_COLLECTION_KEYS: DataCollectionKey[] = [
  'salesReports',
  'vipCustomers',
  'leads',
  'bookings',
  'reminders',
];

function createSettledMap(initialValue: boolean): Record<DataCollectionKey, boolean> {
  return {
    salesReports: initialValue,
    vipCustomers: initialValue,
    leads: initialValue,
    bookings: initialValue,
    tasks: initialValue,
    reminders: initialValue,
    carModels: initialValue,
    tradeIns: initialValue,
  };
}

function formatCollectionErrorMessage(colKey: DataCollectionKey, err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';
  const raw = err instanceof Error ? err.message : String(err);
  const combined = `${code} ${raw}`.toLowerCase();

  if (combined.includes('permission-denied') || combined.includes('insufficient permissions')) {
    return `Permission denied when reading ${colKey}. Verify your account permissions or Firestore rules.`;
  }
  if (combined.includes('unavailable') || combined.includes('offline')) {
    return `Unable to reach Firestore for ${colKey}. Check your internet connection.`;
  }
  if (combined.includes('failed-precondition') || combined.includes('index')) {
    return `Firestore index or precondition required for ${colKey}.`;
  }
  return raw || `Failed to load ${colKey}.`;
}

interface SalesDataContextValue {
  salesReports: SalesReportEntry[];
  vipCustomers: VipCustomer[];
  leads: Lead[];
  bookings: Booking[];
  tasks: Task[];
  reminders: Reminder[];
  customCarModels: CustomCarModel[];
  salesCarModels: string[];
  allCarModels: string[];
  addCarModel: (name: string) => Promise<string>;
  deleteCarModel: (model: CustomCarModel) => Promise<void>;
  loadingData: boolean;
  dashboardLoading: boolean;
  dataError: string | null;
  collectionErrors: Partial<Record<DataCollectionKey, string>>;
  refreshData: () => void;
  dataScope: DataScopeFilter;
  setDataScope: (scope: DataScopeFilter) => void;
  filteredSalesReports: SalesReportEntry[];
  filteredVipCustomers: VipCustomer[];
  filteredLeads: Lead[];
  filteredBookings: Booking[];
  filteredTasks: Task[];
  filteredReminders: Reminder[];
  tradeIns: TradeInRecord[];
  filteredTradeIns: TradeInRecord[];
  buildVisibleUids: (assignedAdvisorId: string) => string[];
}

const SalesDataContext = createContext<SalesDataContextValue | null>(null);

export const SalesDataProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const {
    user,
    profile,
    authLoading,
    authError,
    isAdmin,
    isManager,
    teamMembers,
  } = useAuth();
  const [salesReports, setSalesReports] = useState<SalesReportEntry[]>([]);
  const [vipCustomers, setVipCustomers] = useState<VipCustomer[]>([]);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [customCarModels, setCustomCarModels] = useState<CustomCarModel[]>([]);
  const [tradeIns, setTradeIns] = useState<TradeInRecord[]>([]);
  const [settledMap, setSettledMap] = useState<Record<DataCollectionKey, boolean>>(() =>
    createSettledMap(true)
  );
  const [collectionErrors, setCollectionErrors] = useState<
    Partial<Record<DataCollectionKey, string>>
  >({});
  const [reloadNonce, setReloadNonce] = useState(0);
  const [dataScope, setDataScope] = useState<DataScopeFilter>('all');

  const userUid = user?.uid ?? null;
  const userEmailVerified = Boolean(user?.emailVerified);
  const isBootstrappedAdmin = Boolean(
    userEmailVerified &&
      user?.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase()
  );
  const isInactiveAccount = Boolean(
    !isBootstrappedAdmin && profile && profile.isActive === false
  );
  const hasFullCollectionAccess = Boolean(
    isBootstrappedAdmin ||
      (profile && profile.isActive !== false && (isAdmin || isManager))
  );

  const refreshData = useCallback(() => {
    setReloadNonce((n) => n + 1);
  }, []);

  useEffect(() => {
    if (!userUid || !userEmailVerified || authLoading) {
      setSalesReports([]);
      setVipCustomers([]);
      setLeads([]);
      setBookings([]);
      setTasks([]);
      setReminders([]);
      setCustomCarModels([]);
      setTradeIns([]);
      setCollectionErrors({});
      setSettledMap(createSettledMap(true));
      return;
    }

    if (isInactiveAccount) {
      setSalesReports([]);
      setVipCustomers([]);
      setLeads([]);
      setBookings([]);
      setTasks([]);
      setReminders([]);
      setCustomCarModels([]);
      setTradeIns([]);
      setCollectionErrors({
        leads: 'Your CRM account is currently inactive. Contact an administrator to restore access.',
      });
      setSettledMap(createSettledMap(true));
      return;
    }

    if (!isBootstrappedAdmin && !profile) {
      setSalesReports([]);
      setVipCustomers([]);
      setLeads([]);
      setBookings([]);
      setTasks([]);
      setReminders([]);
      setCustomCarModels([]);
      setTradeIns([]);
      setCollectionErrors(
        authError
          ? {
              leads: authError,
            }
          : {}
      );
      setSettledMap(createSettledMap(Boolean(authError)));
      return;
    }

    let isActive = true;
    setCollectionErrors({});
    setSettledMap(createSettledMap(false));

    const markSettled = (key: DataCollectionKey) => {
      if (!isActive) return;
      setSettledMap((prev) => (prev[key] ? prev : { ...prev, [key]: true }));
    };

    const clearCollectionError = (key: DataCollectionKey) => {
      if (!isActive) return;
      setCollectionErrors((prev) => {
        if (!(key in prev)) return prev;
        const next = { ...prev };
        delete next[key];
        return next;
      });
    };

    const handleListenerError = (key: DataCollectionKey, err: unknown) => {
      try {
        handleFirestoreError(err, OperationType.LIST, key);
      } catch {
        // Structured error logged by handleFirestoreError; handle gracefully in UI state
      }
      if (!isActive) return;
      const readable = formatCollectionErrorMessage(key, err);
      setCollectionErrors((prev) => ({ ...prev, [key]: readable }));
      markSettled(key);
    };

    const makeQuery = (colName: string) =>
      hasFullCollectionAccess
        ? query(collection(db, colName))
        : query(
            collection(db, colName),
            where('visibleToUids', 'array-contains', userUid)
          );

    const unsubSales = onSnapshot(
      makeQuery('salesReports'),
      (snap) => {
        if (!isActive) return;
        setSalesReports(
          snap.docs.map((d) => ({ id: d.id, ...d.data() } as SalesReportEntry))
        );
        clearCollectionError('salesReports');
        markSettled('salesReports');
      },
      (err) => handleListenerError('salesReports', err)
    );

    const unsubVip = onSnapshot(
      makeQuery('vipCustomers'),
      (snap) => {
        if (!isActive) return;
        setVipCustomers(
          snap.docs.map((d) => ({ id: d.id, ...d.data() } as VipCustomer))
        );
        clearCollectionError('vipCustomers');
        markSettled('vipCustomers');
      },
      (err) => handleListenerError('vipCustomers', err)
    );

    const unsubLeads = onSnapshot(
      makeQuery('leads'),
      (snap) => {
        if (!isActive) return;
        setLeads(snap.docs.map((d) => ({ id: d.id, ...d.data() } as Lead)));
        clearCollectionError('leads');
        markSettled('leads');
      },
      (err) => handleListenerError('leads', err)
    );

    const unsubBookings = onSnapshot(
      makeQuery('bookings'),
      (snap) => {
        if (!isActive) return;
        setBookings(
          snap.docs.map((d) => ({ id: d.id, ...d.data() } as Booking))
        );
        clearCollectionError('bookings');
        markSettled('bookings');
      },
      (err) => handleListenerError('bookings', err)
    );

    const unsubTasks = onSnapshot(
      makeQuery('tasks'),
      (snap) => {
        if (!isActive) return;
        setTasks(snap.docs.map((d) => ({ id: d.id, ...d.data() } as Task)));
        clearCollectionError('tasks');
        markSettled('tasks');
      },
      (err) => handleListenerError('tasks', err)
    );

    const unsubReminders = onSnapshot(
      makeQuery('reminders'),
      (snap) => {
        if (!isActive) return;
        setReminders(
          snap.docs.map((d) => ({ id: d.id, ...d.data() } as Reminder))
        );
        clearCollectionError('reminders');
        markSettled('reminders');
      },
      (err) => handleListenerError('reminders', err)
    );

    const unsubModels = onSnapshot(
      query(collection(db, 'carModels'), where('isActive', '==', true)),
      (snap) => {
        if (!isActive) return;
        const items = snap.docs
          .map((d) => ({ id: d.id, ...d.data() } as CustomCarModel))
          .sort((a, b) => a.name.localeCompare(b.name));
        setCustomCarModels(items);
        clearCollectionError('carModels');
        markSettled('carModels');
      },
      (err) => handleListenerError('carModels', err)
    );

    const unsubTradeIns = onSnapshot(
      makeQuery('tradeIns'),
      (snap) => {
        if (!isActive) return;
        setTradeIns(
          snap.docs.map((d) => ({ id: d.id, ...d.data() } as TradeInRecord))
        );
        clearCollectionError('tradeIns');
        markSettled('tradeIns');
      },
      (err) => handleListenerError('tradeIns', err)
    );

    // Safety guard: never leave skeleton loading stuck indefinitely on offline/stalled connections
    const timeoutId = window.setTimeout(() => {
      if (!isActive) return;
      setSettledMap((prev) => {
        const pendingKeys = ALL_COLLECTION_KEYS.filter((k) => !prev[k]);
        if (pendingKeys.length === 0) return prev;
        setCollectionErrors((errPrev) => {
          const next = { ...errPrev };
          for (const k of pendingKeys) {
            if (!next[k]) {
              next[k] =
                'Firestore response timed out. Showing available data — check your connection and click Retry.';
            }
          }
          return next;
        });
        return createSettledMap(true);
      });
    }, 10000);

    return () => {
      isActive = false;
      window.clearTimeout(timeoutId);
      unsubSales();
      unsubVip();
      unsubLeads();
      unsubBookings();
      unsubTasks();
      unsubReminders();
      unsubModels();
      unsubTradeIns();
    };
  }, [
    userUid,
    userEmailVerified,
    authLoading,
    profile?.uid,
    profile?.role,
    profile?.isActive,
    authError,
    isBootstrappedAdmin,
    isInactiveAccount,
    hasFullCollectionAccess,
    reloadNonce,
  ]);

  const loadingData = useMemo(
    () => ALL_COLLECTION_KEYS.some((key) => !settledMap[key]),
    [settledMap]
  );

  const dashboardLoading = useMemo(
    () => DASHBOARD_COLLECTION_KEYS.some((key) => !settledMap[key]),
    [settledMap]
  );

  const dataError = useMemo(() => {
    const entries = Object.values(collectionErrors).filter(Boolean) as string[];
    if (entries.length === 0) return null;
    const unique = Array.from(new Set(entries));
    return unique[0];
  }, [collectionErrors]);

  const salesCarModels = useMemo(() => {
    const result: string[] = [...SALES_CAR_MODELS];
    const seen = new Set(result.map((m) => m.toLowerCase()));
    for (const cm of customCarModels) {
      const key = cm.name.trim().toLowerCase();
      if (key && !seen.has(key)) {
        seen.add(key);
        result.push(cm.name.trim());
      }
    }
    for (const entry of salesReports) {
      const m = entry.model?.trim();
      if (m && !seen.has(m.toLowerCase())) {
        seen.add(m.toLowerCase());
        result.push(m);
      }
    }
    return result;
  }, [customCarModels, salesReports]);

  const allCarModels = useMemo(() => {
    const result: string[] = [...ALL_CAR_MODELS];
    const seen = new Set(result.map((m) => m.toLowerCase()));
    for (const cm of customCarModels) {
      const key = cm.name.trim().toLowerCase();
      if (key && !seen.has(key)) {
        seen.add(key);
        result.push(cm.name.trim());
      }
    }
    for (const m of salesCarModels) {
      const key = m.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        result.push(m);
      }
    }
    return result;
  }, [customCarModels, salesCarModels]);

  const addCarModel = useCallback(
    async (rawName: string): Promise<string> => {
      if (!user) {
        throw new Error('Sign in required.');
      }
      const cleanName = rawName.trim().replace(/\s+/g, ' ').slice(0, 50);
      if (!cleanName) {
        throw new Error('Enter a model name.');
      }

      const lower = cleanName.toLowerCase();
      const existsInSales = SALES_CAR_MODELS.some(
        (m) => m.toLowerCase() === lower
      );
      const existsInCustom = customCarModels.some(
        (m) => m.name.trim().toLowerCase() === lower
      );
      if (existsInSales || existsInCustom) {
        throw new Error(`"${cleanName}" already exists.`);
      }

      const slugBase = cleanName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 48);
      const slug = `${slugBase || 'model'}_${Date.now().toString(36)}`.slice(0, 64);

      try {
        await addDoc(collection(db, 'carModels'), {
          name: cleanName,
          slug,
          isActive: true,
          ownerId: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        return cleanName;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, 'carModels');
      }
    },
    [user, customCarModels]
  );

  const deleteCarModel = useCallback(async (model: CustomCarModel) => {
    try {
      await deleteDoc(doc(db, 'carModels', model.id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `carModels/${model.id}`);
    }
  }, []);

  const buildVisibleUids = useCallback(
    (assignedAdvisorId: string): string[] => {
      const set = new Set<string>();
      if (user?.uid) set.add(user.uid);
      if (assignedAdvisorId) set.add(assignedAdvisorId);
      for (const m of teamMembers) {
        if (m.isActive && (m.role === 'Admin' || m.role === 'Manager')) {
          set.add(m.uid);
        }
      }
      return Array.from(set).slice(0, 20);
    },
    [user?.uid, teamMembers]
  );

  const filterByScope = useCallback(
    <T extends { isDemo: boolean }>(items: T[]): T[] => {
      if (dataScope === 'actual') return items.filter((i) => !i.isDemo);
      if (dataScope === 'demo') return items.filter((i) => i.isDemo);
      return items;
    },
    [dataScope]
  );

  const filteredSalesReports = useMemo(
    () => filterByScope(salesReports),
    [filterByScope, salesReports]
  );
  const filteredVipCustomers = useMemo(
    () => filterByScope(vipCustomers),
    [filterByScope, vipCustomers]
  );
  const filteredLeads = useMemo(
    () => filterByScope(leads),
    [filterByScope, leads]
  );
  const filteredBookings = useMemo(
    () => filterByScope(bookings),
    [filterByScope, bookings]
  );
  const filteredTasks = useMemo(
    () => filterByScope(tasks),
    [filterByScope, tasks]
  );
  const filteredReminders = useMemo(
    () => filterByScope(reminders),
    [filterByScope, reminders]
  );
  const filteredTradeIns = useMemo(
    () => filterByScope(tradeIns),
    [filterByScope, tradeIns]
  );

  return (
    <SalesDataContext.Provider
      value={{
        salesReports,
        vipCustomers,
        leads,
        bookings,
        tasks,
        reminders,
        customCarModels,
        salesCarModels,
        allCarModels,
        addCarModel,
        deleteCarModel,
        loadingData,
        dashboardLoading,
        dataError,
        collectionErrors,
        refreshData,
        dataScope,
        setDataScope,
        filteredSalesReports,
        filteredVipCustomers,
        filteredLeads,
        filteredBookings,
        filteredTasks,
        filteredReminders,
        tradeIns,
        filteredTradeIns,
        buildVisibleUids,
      }}
    >
      {children}
    </SalesDataContext.Provider>
  );
};

export function useSalesData() {
  const ctx = useContext(SalesDataContext);
  if (!ctx) throw new Error('useSalesData must be used within SalesDataProvider');
  return ctx;
}
