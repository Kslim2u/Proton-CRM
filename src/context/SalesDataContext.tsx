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
  const { user, teamMembers } = useAuth();
  const [salesReports, setSalesReports] = useState<SalesReportEntry[]>([]);
  const [vipCustomers, setVipCustomers] = useState<VipCustomer[]>([]);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [customCarModels, setCustomCarModels] = useState<CustomCarModel[]>([]);
  const [tradeIns, setTradeIns] = useState<TradeInRecord[]>([]);
  const [loadingCount, setLoadingCount] = useState(0);
  const [dataScope, setDataScope] = useState<DataScopeFilter>('all');

  const isBootstrappedAdmin = Boolean(
    user?.emailVerified &&
      user?.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase()
  );

  useEffect(() => {
    if (!user || !user.emailVerified) {
      setSalesReports([]);
      setVipCustomers([]);
      setLeads([]);
      setBookings([]);
      setTasks([]);
      setReminders([]);
      setCustomCarModels([]);
      setTradeIns([]);
      setLoadingCount(0);
      return;
    }

    setLoadingCount(8);
    const doneOne = () => setLoadingCount((c) => Math.max(0, c - 1));

    const makeQuery = (colName: string) =>
      isBootstrappedAdmin
        ? query(collection(db, colName))
        : query(
            collection(db, colName),
            where('visibleToUids', 'array-contains', user.uid)
          );

    const unsubSales = onSnapshot(
      makeQuery('salesReports'),
      (snap) => {
        setSalesReports(
          snap.docs.map((d) => ({ id: d.id, ...d.data() } as SalesReportEntry))
        );
        doneOne();
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'salesReports')
    );

    const unsubVip = onSnapshot(
      makeQuery('vipCustomers'),
      (snap) => {
        setVipCustomers(
          snap.docs.map((d) => ({ id: d.id, ...d.data() } as VipCustomer))
        );
        doneOne();
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'vipCustomers')
    );

    const unsubLeads = onSnapshot(
      makeQuery('leads'),
      (snap) => {
        setLeads(snap.docs.map((d) => ({ id: d.id, ...d.data() } as Lead)));
        doneOne();
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'leads')
    );

    const unsubBookings = onSnapshot(
      makeQuery('bookings'),
      (snap) => {
        setBookings(
          snap.docs.map((d) => ({ id: d.id, ...d.data() } as Booking))
        );
        doneOne();
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'bookings')
    );

    const unsubTasks = onSnapshot(
      makeQuery('tasks'),
      (snap) => {
        setTasks(snap.docs.map((d) => ({ id: d.id, ...d.data() } as Task)));
        doneOne();
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'tasks')
    );

    const unsubReminders = onSnapshot(
      makeQuery('reminders'),
      (snap) => {
        setReminders(
          snap.docs.map((d) => ({ id: d.id, ...d.data() } as Reminder))
        );
        doneOne();
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'reminders')
    );

    const unsubModels = onSnapshot(
      query(collection(db, 'carModels'), where('isActive', '==', true)),
      (snap) => {
        const items = snap.docs
          .map((d) => ({ id: d.id, ...d.data() } as CustomCarModel))
          .sort((a, b) => a.name.localeCompare(b.name));
        setCustomCarModels(items);
        doneOne();
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'carModels')
    );

    const unsubTradeIns = onSnapshot(
      makeQuery('tradeIns'),
      (snap) => {
        setTradeIns(
          snap.docs.map((d) => ({ id: d.id, ...d.data() } as TradeInRecord))
        );
        doneOne();
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'tradeIns')
    );

    return () => {
      unsubSales();
      unsubVip();
      unsubLeads();
      unsubBookings();
      unsubTasks();
      unsubReminders();
      unsubModels();
      unsubTradeIns();
    };
  }, [user, isBootstrappedAdmin]);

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
        loadingData: loadingCount > 0,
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
