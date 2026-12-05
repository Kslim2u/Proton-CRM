import {
  collection,
  doc,
  getDocs,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, OperationType, handleFirestoreError } from './firebase';

function addDaysIso(baseDate: Date, days: number): string {
  const d = new Date(baseDate);
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

function subtractDaysIso(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T09:00:00`);
  d.setDate(d.getDate() - days);
  return d.toISOString().slice(0, 10);
}

export async function seedDemoData(params: {
  uid: string;
  displayName: string;
  visibleToUids: string[];
}): Promise<number> {
  const { uid, displayName, visibleToUids } = params;
  const now = new Date();
  const batch = writeBatch(db);
  let count = 0;

  // 1. Sample Sales Report Entries (December 2026 + November 2026 for trend)
  const sampleSales = [
    { orderRef: 'DEMO_ORD_1201', year: 2026, month: 12, model: 'Saga', stage: 'Delivered', quantity: 2, customerName: 'Demo - Encik Hisham', remarks: 'Standard AT fleet' },
    { orderRef: 'DEMO_ORD_1202', year: 2026, month: 12, model: 'S70 RS', stage: 'Booking', quantity: 1, customerName: 'Demo - Melissa Tan', remarks: 'Flagship Quartz Black' },
    { orderRef: 'DEMO_ORD_1203', year: 2026, month: 12, model: 'S70 NA', stage: 'Register', quantity: 1, customerName: 'Demo - Ariff Razak', remarks: 'Executive Silver' },
    { orderRef: 'DEMO_ORD_1204', year: 2026, month: 12, model: 'X50', stage: 'Pending', quantity: 2, customerName: 'Demo - Suresh Nair', remarks: 'Awaiting bank LOU' },
    { orderRef: 'DEMO_ORD_1205', year: 2026, month: 12, model: 'X70', stage: 'Request', quantity: 1, customerName: 'Demo - Nurul Huda', remarks: 'Premium X Marine Blue' },
    { orderRef: 'DEMO_ORD_1206', year: 2026, month: 12, model: 'X90', stage: 'Delivered', quantity: 1, customerName: 'Demo - Dato Azman', remarks: '6-Seater Flagship' },
    { orderRef: 'DEMO_ORD_1207', year: 2026, month: 12, model: 'X50', stage: 'Delivered', quantity: 1, customerName: 'Demo - Kelvin Wong', remarks: 'TGDi Flagship' },
    { orderRef: 'DEMO_ORD_1101', year: 2026, month: 11, model: 'Saga', stage: 'Delivered', quantity: 3, customerName: 'Demo - Nov Fleet', remarks: 'Nov closed batch' },
    { orderRef: 'DEMO_ORD_1102', year: 2026, month: 11, model: 'X50', stage: 'Delivered', quantity: 2, customerName: 'Demo - Nov X50', remarks: 'Nov delivered' },
    { orderRef: 'DEMO_ORD_1001', year: 2026, month: 10, model: 'S70 RS', stage: 'Delivered', quantity: 2, customerName: 'Demo - Oct S70', remarks: 'Oct delivered' },
  ];

  for (const s of sampleSales) {
    const docId = `demo_${s.orderRef}`;
    batch.set(doc(db, 'salesReports', docId), {
      ...s,
      advisorName: displayName,
      assignedAdvisorId: uid,
      ownerId: uid,
      visibleToUids,
      isDemo: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    count++;
  }

  // 2. Sample VIP Customers with upcoming insurance & road tax expiries
  const insSoon1 = addDaysIso(now, 12); // triggers 14d & 30d window
  const insSoon2 = addDaysIso(now, 26); // triggers 30d window
  const rtSoon1 = addDaysIso(now, 18);

  const sampleVips = [
    {
      id: 'demo_vip_1',
      customerName: 'Demo - Faridah binti Omar',
      phoneNumber: '0123456789',
      email: 'faridah.demo@example.com',
      registrationDate: '2024-12-15',
      carModel: 'X50',
      carPlateNumber: 'VKL8821',
      insuranceExpiryDate: insSoon1,
      roadTaxExpiryDate: rtSoon1,
      remarks: 'Prefers comprehensive Allianz renewal quote.',
    },
    {
      id: 'demo_vip_2',
      customerName: 'Demo - Jason Chong',
      phoneNumber: '0167789012',
      email: 'jason.demo@example.com',
      registrationDate: '2025-12-29',
      carModel: 'S70 RS',
      carPlateNumber: 'WYY4510',
      insuranceExpiryDate: insSoon2,
      roadTaxExpiryDate: addDaysIso(now, 29),
      remarks: 'Requested NCD transfer confirmation.',
    },
  ];

  for (const v of sampleVips) {
    const { id, ...rest } = v;
    batch.set(doc(db, 'vipCustomers', id), {
      ...rest,
      driveFiles: [],
      assignedAdvisorId: uid,
      assignedAdvisorName: displayName,
      ownerId: uid,
      visibleToUids,
      isDemo: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    count++;

    // Create 30d, 14d, 7d insurance & road tax reminders
    const thresholds = [
      { days: 30, type: 'Insurance 30d' },
      { days: 14, type: 'Insurance 14d' },
      { days: 7, type: 'Insurance 7d' },
    ] as const;

    for (const t of thresholds) {
      batch.set(doc(db, 'reminders', `${id}_ins_${t.days}`), {
        type: t.type,
        targetId: id,
        targetCollection: 'vipCustomers',
        title: `Insurance Renewal (${t.days}d prior) - ${v.carPlateNumber}`,
        customerName: v.customerName,
        carPlateNumber: v.carPlateNumber,
        dueDate: subtractDaysIso(v.insuranceExpiryDate, t.days),
        daysBefore: t.days,
        status: 'Pending',
        assignedAdvisorId: uid,
        ownerId: uid,
        visibleToUids,
        isDemo: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      count++;
    }

    batch.set(doc(db, 'reminders', `${id}_roadtax`), {
      type: 'Road Tax',
      targetId: id,
      targetCollection: 'vipCustomers',
      title: `Road Tax Expiry - ${v.carPlateNumber}`,
      customerName: v.customerName,
      carPlateNumber: v.carPlateNumber,
      dueDate: v.roadTaxExpiryDate,
      daysBefore: 0,
      status: 'Pending',
      assignedAdvisorId: uid,
      ownerId: uid,
      visibleToUids,
      isDemo: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    count++;
  }

  // 3. Sample CRM Leads
  const sampleLeads = [
    {
      id: 'demo_lead_1',
      customerName: 'Demo - Daniel Lim',
      phone: '0173345566',
      leadSource: 'Social Media',
      modelInterest: 'S70 RS',
      tradeIn: {
        hasTradeIn: true,
        specification: 'Honda City 1.5 V',
        year: '2019',
        mileage: '78000',
        outstandingLoan: 'RM 28,000',
      },
      testDrive: 'Yes',
      occupation: 'Senior Architect',
      location: 'Petaling Jaya',
      expectedPurchaseDate: addDaysIso(now, 14),
      competitor: 'Honda City RS',
      nextFollowUpDate: addDaysIso(now, 2),
      leadStatus: 'Hot',
      remarks: 'Loved S70 RS acceleration during test drive; reviewing Maybank rate.',
      followUpHistory: [
        { date: addDaysIso(now, -2), note: 'Completed 20-min test drive at Glenmarie.', byName: displayName },
      ],
      convertedBookingId: '',
    },
    {
      id: 'demo_lead_2',
      customerName: 'Demo - Siti Aishah',
      phone: '0198812233',
      leadSource: 'Roadshow',
      modelInterest: 'X50',
      tradeIn: {
        hasTradeIn: false,
        specification: '',
        year: '',
        mileage: '',
        outstandingLoan: '',
      },
      testDrive: 'No',
      occupation: 'Pharmacist',
      location: 'Subang Jaya',
      expectedPurchaseDate: addDaysIso(now, 25),
      competitor: 'Perodua Ativa',
      nextFollowUpDate: addDaysIso(now, 1),
      leadStatus: 'Warm',
      remarks: 'Comparing Flagship vs Executive trim.',
      followUpHistory: [
        { date: addDaysIso(now, -1), note: 'Sent e-brochure and monthly installment table via WhatsApp.', byName: displayName },
      ],
      convertedBookingId: '',
    },
    {
      id: 'demo_lead_3',
      customerName: 'Demo - Hafizuddin Malik',
      phone: '0135549988',
      leadSource: 'Walk In',
      modelInterest: 'eMas',
      tradeIn: {
        hasTradeIn: false,
        specification: '',
        year: '',
        mileage: '',
        outstandingLoan: '',
      },
      testDrive: 'Yes',
      occupation: 'IT Consultant',
      location: 'Cyberjaya',
      expectedPurchaseDate: addDaysIso(now, 45),
      competitor: 'BYD Atto 3',
      nextFollowUpDate: addDaysIso(now, 5),
      leadStatus: 'Cold',
      remarks: 'Waiting for condo EV wallbox approval.',
      followUpHistory: [],
      convertedBookingId: '',
    },
  ];

  for (const l of sampleLeads) {
    const { id, ...rest } = l;
    batch.set(doc(db, 'leads', id), {
      ...rest,
      assignedAdvisorId: uid,
      assignedAdvisorName: displayName,
      ownerId: uid,
      visibleToUids,
      isDemo: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    count++;
  }

  // 4. Sample Bookings & Delivery Pipeline
  const sampleBookings = [
    {
      id: 'demo_booking_1',
      customerName: 'Demo - Nurul Ain',
      phone: '01122334455',
      carModel: 'X50',
      carNumber: 'VNA 5050',
      tradeIn: 'Myvi 1.5 AV 2018 (RM 18k balance)',
      pendingDocuments: {
        documentCollection: 'Completed',
        documentVerification: 'Approved',
        agreementSigning: 'Completed',
        date: addDaysIso(now, -6),
        remarks: 'Full NRIC, 3-month payslip & bank statement verified.',
      },
      requestStock: {
        status: 'Completed',
        date: addDaysIso(now, -4),
        remarks: 'Snow White Flagship requested from Shah Alam.',
      },
      louDate: {
        status: 'Completed',
        date: addDaysIso(now, -3),
        remarks: 'Public Bank LOU issued.',
      },
      allocation: {
        status: 'Completed',
        date: addDaysIso(now, -1),
        chassisNo: 'PL1X50TGDI2026991',
        remarks: 'Unit arrived at PDI bay.',
      },
      preDelivery: {
        pdc: true,
        freeGift: true,
        ucm: false,
        tinted: true,
        date: addDaysIso(now, 1),
        remarks: 'Pending UCM final polish before handover.',
      },
      delivery: {
        status: 'Pending',
        deliveryDate: addDaysIso(now, 3),
        completedDetails: '',
        remarks: 'Showroom bay 2 reserved 10:30 AM.',
      },
      nextFollowUpDate: addDaysIso(now, -1), // intentionally overdue for testing overdue badge!
      currentStage: 'Pre-Delivery',
    },
    {
      id: 'demo_booking_2',
      customerName: 'Demo - Tan Wei Ming',
      phone: '0129901122',
      carModel: 'S70 RS',
      carNumber: 'Pending',
      tradeIn: 'None',
      pendingDocuments: {
        documentCollection: 'Completed',
        documentVerification: 'Pending',
        agreementSigning: 'Pending',
        date: addDaysIso(now, 0),
        remarks: 'Waiting for latest EPF statement.',
      },
      requestStock: { status: 'Pending', date: '', remarks: '' },
      louDate: { status: 'Pending', date: '', remarks: '' },
      allocation: { status: 'Pending', date: '', chassisNo: '', remarks: '' },
      preDelivery: { pdc: false, freeGift: false, ucm: false, tinted: false, date: '', remarks: '' },
      delivery: { status: 'Pending', deliveryDate: '', completedDetails: '', remarks: '' },
      nextFollowUpDate: addDaysIso(now, 2),
      currentStage: 'Pending Documents',
    },
  ];

  for (const b of sampleBookings) {
    const { id, ...rest } = b;
    batch.set(doc(db, 'bookings', id), {
      ...rest,
      assignedAdvisorId: uid,
      assignedAdvisorName: displayName,
      ownerId: uid,
      visibleToUids,
      isDemo: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    count++;
  }

  // 5. Sample To Do Tasks
  const sampleTasks = [
    {
      id: 'demo_task_1',
      title: 'S70 RS Test Drive - Daniel Lim',
      category: 'Test Drive Appointment',
      dateTime: `${addDaysIso(now, 1)}T10:30`,
      customerContact: 'Daniel Lim · 0173345566',
      location: 'Proton Edar Glenmarie Bay 1',
      reminderMinutes: 30,
      status: 'Pending',
      remarks: 'Prepare trade-in valuation form for Honda City.',
    },
    {
      id: 'demo_task_2',
      title: 'Weekend Mall Roadshow Booth',
      category: 'Roadshow',
      dateTime: `${addDaysIso(now, 3)}T09:00`,
      customerContact: 'Showroom Team',
      location: 'Sunway Pyramid Concourse',
      reminderMinutes: 60,
      status: 'In Progress',
      remarks: 'Display units: X50 Flagship & eMas 7.',
    },
    {
      id: 'demo_task_3',
      title: 'X90 Walkaround Reels Shoot',
      category: 'Video Shooting',
      dateTime: `${addDaysIso(now, 2)}T15:00`,
      customerContact: 'Marketing Crew',
      location: 'Showroom Studio Area',
      reminderMinutes: 45,
      status: 'Pending',
      remarks: 'Highlight 48V EMS hybrid cabin features.',
    },
    {
      id: 'demo_task_4',
      title: 'Publish S70 Delivery Handover Clip',
      category: 'Video Upload Date',
      dateTime: `${addDaysIso(now, 4)}T12:00`,
      customerContact: 'Social Media Channel',
      location: 'TikTok & Instagram',
      reminderMinutes: 30,
      status: 'Pending',
      remarks: 'Tag dealership location.',
    },
  ];

  for (const t of sampleTasks) {
    const { id, ...rest } = t;
    batch.set(doc(db, 'tasks', id), {
      ...rest,
      assignedPersonId: uid,
      assignedPersonName: displayName,
      ownerId: uid,
      visibleToUids,
      isDemo: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    count++;
  }

  // 6. Sample Trade-In Valuations
  const sampleTradeIns = [
    {
      id: 'demo_tradein_1',
      model: 'Honda City',
      spec: '1.5 V',
      year: '2019',
      platform: 'Carsome',
      offerPrice: 44500,
      profit: 2800,
    },
    {
      id: 'demo_tradein_2',
      model: 'Perodua Myvi',
      spec: '1.5 AV',
      year: '2020',
      platform: 'Carro',
      offerPrice: 36000,
      profit: 1900,
    },
  ];

  for (const ti of sampleTradeIns) {
    const { id, ...rest } = ti;
    batch.set(doc(db, 'tradeIns', id), {
      ...rest,
      assignedAdvisorId: uid,
      assignedAdvisorName: displayName,
      ownerId: uid,
      visibleToUids,
      isDemo: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    count++;
  }

  try {
    await batch.commit();
    return count;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'demoSeedBatch');
  }
}

export async function clearDemoData(uid: string, isBootstrappedAdmin: boolean): Promise<number> {
  const collections = [
    'salesReports',
    'vipCustomers',
    'leads',
    'bookings',
    'tasks',
    'reminders',
    'tradeIns',
  ] as const;

  const batch = writeBatch(db);
  let deleted = 0;

  for (const colName of collections) {
    try {
      const q = isBootstrappedAdmin
        ? query(collection(db, colName), where('isDemo', '==', true))
        : query(
            collection(db, colName),
            where('ownerId', '==', uid),
            where('isDemo', '==', true)
          );
      const snap = await getDocs(q);
      snap.forEach((docSnap) => {
        batch.delete(docSnap.ref);
        deleted++;
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, colName);
    }
  }

  if (deleted > 0) {
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, 'clearDemoBatch');
    }
  }
  return deleted;
}
