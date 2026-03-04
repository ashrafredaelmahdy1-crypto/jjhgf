// ====================================
// Firebase Pump Control Module
// إدارة المضخة والري
// ====================================

import {
  database,
  ref,
  set,
  update,
  get,
  onValue
} from './firebase-config.js';

import { getCurrentUserId } from './firebase-auth.js';

// ====================================
// 📍 المسارات المساعدة لـ ESP32
// ====================================
const FARM_ID = "farm_001";
const PUMP_ID = "pump_001";
const SENSOR_ID = "sensor_001";

function getPumpStatusRef() {
  return ref(database, `pumps/${FARM_ID}/${PUMP_ID}/status`);
}

function getPumpControlRef() {
  return ref(database, `pumps/${FARM_ID}/${PUMP_ID}/commands`);
}

function getPumpEventsRef() {
  return ref(database, `irrigation/${FARM_ID}/logs/lastEvent`);
}

function getSensorRef() {
  return ref(database, `sensors/${FARM_ID}/${SENSOR_ID}/lastReading`);
}

// ====================================
// 💧 تشغيل المضخة
// ====================================
export async function turnOnPump(plotId) {
  try {
    const userId = getCurrentUserId();
    if (!userId) throw new Error('المستخدم غير مسجل');

    const commandRef = getPumpControlRef();
    const pumpStatusRef = getPumpStatusRef();
    const eventsRef = getPumpEventsRef();

    // إرسال أمر تشغيل
    await set(commandRef, {
      action: 'turn_on',
      status: 'pending',
      reason: 'manual',
      timestamp: Date.now()
    });

    // تحديث الحالة + تسجيل وقت البداية
    await update(pumpStatusRef, { state: 'on', startTime: Date.now() });
    await set(eventsRef, { state: 'on', mode: 'manual', startTime: Date.now() });

    console.log('✓ تم إرسال أمر تشغيل المضخة وتحديث الواجهة');
    return true;
  } catch (error) {
    console.error('❌ خطأ في تشغيل المضخة:', error.message);
    throw error;
  }
}

// ====================================
// 🛑 إيقاف المضخة
// ====================================
export async function turnOffPump(plotId) {
  try {
    const userId = getCurrentUserId();
    if (!userId) throw new Error('المستخدم غير مسجل');

    const commandRef = getPumpControlRef();
    const pumpStatusRef = getPumpStatusRef();
    const eventsRef = getPumpEventsRef();

    // إرسال أمر إيقاف
    await set(commandRef, {
      action: 'turn_off',
      status: 'pending',
      reason: 'manual',
      timestamp: Date.now()
    });

    // حساب مدة التشغيل
    const snapshot = await get(pumpStatusRef);
    let duration = 0;
    if (snapshot.exists() && snapshot.val().startTime) {
      duration = Math.floor((Date.now() - snapshot.val().startTime) / 1000); // بالثواني
    }

    // تحديث الحالة + تسجيل مدة التشغيل
    await update(pumpStatusRef, { state: 'off', duration });
    await set(eventsRef, { state: 'off', mode: 'manual', duration, timestamp: Date.now() });

    console.log('✓ تم إرسال أمر إيقاف المضخة وتحديث الواجهة');
    return true;
  } catch (error) {
    console.error('❌ خطأ في إيقاف المضخة:', error.message);
    throw error;
  }
}

// ====================================
// 🔄 الحصول على حالة المضخة
// ====================================
export async function getPumpStatus(plotId) {
  try {
    const pumpStatusRef = getPumpStatusRef();
    const snapshot = await get(pumpStatusRef);

    if (snapshot.exists()) {
      const data = snapshot.val();
      return {
        status: data.state === 'on' ? 'on' : 'off',
        mode: data.mode === 'auto' ? 'auto' : 'manual'
      };
    }
    return { mode: 'manual', status: 'off' };
  } catch (error) {
    console.error('❌ خطأ في قراءة حالة المضخة:', error.message);
    return { mode: 'manual', status: 'off' };
  }
}

// ====================================
// 📡 الاستماع لحالة المضخة في الوقت الفعلي
// ====================================
export function listenToPumpStatus(plotId, callback) {
  try {
    const pumpStatusRef = getPumpStatusRef();

    const unsubscribe = onValue(pumpStatusRef, (snapshot) => {
      if (snapshot.exists()) {
        console.log('📡 تحديث حالة المضخة');
        const data = snapshot.val();
        callback({
          status: data.state === 'on' ? 'on' : 'off',
          mode: data.mode === 'auto' ? 'auto' : 'manual'
        });
      } else {
        callback({ status: 'off', mode: 'manual' });
      }
    });

    return unsubscribe;
  } catch (error) {
    console.error('❌ خطأ في الاستماع للمضخة:', error.message);
    return () => { };
  }
}

// ====================================
// 🔀 تعيين نمط الري (يدوي/تلقائي)
// ====================================
export async function setIrrigationMode(plotId, mode) {
  try {
    const userId = getCurrentUserId();
    if (!userId) throw new Error('المستخدم غير مسجل');

    if (!['manual', 'auto'].includes(mode)) {
      throw new Error('النمط يجب أن يكون "manual" أو "auto"');
    }

    const pumpStatusRef = getPumpStatusRef();
    await update(pumpStatusRef, { mode: mode });

    const eventsRef = getPumpEventsRef();
    await update(eventsRef, { mode: mode });

    console.log('✓ تم تعيين نمط الري:', mode);
    return true;
  } catch (error) {
    console.error('❌ خطأ في تعيين نمط الري:', error.message);
    throw error;
  }
}

// ====================================
// الاستماع لبيانات الحساسات (ESP32)
// ====================================
export function listenToSensors(callback) {
  try {
    const sensorRef = getSensorRef();
    const unsubscribe = onValue(sensorRef, (snapshot) => {
      if (snapshot.exists()) {
        callback(snapshot.val());
      }
    });
    return unsubscribe;
  } catch (error) {
    console.error('❌ خطأ في متابعة الحساسات:', error.message);
    return () => { };
  }
}

// ====================================
// 📖 الحصول على أحداث المضخة (آخر حالة فقط)
// ====================================
export async function getPumpEvents(plotId) {
  try {
    const eventsRef = getPumpEventsRef();
    const snapshot = await get(eventsRef);

    if (snapshot.exists()) {
      return snapshot.val();
    }
    return { status: 'off', mode: 'manual' };
  } catch (error) {
    console.error('❌ خطأ في قراءة أحداث المضخة:', error.message);
    return { status: 'off', mode: 'manual' };
  }
}

// ====================================
// 📊 إحصائيات المضخة (آخر حالة فقط)
// ====================================
export async function getPumpStatistics(plotId) {
  try {
    const lastEvent = await getPumpEvents(plotId);

    let totalRunTime = 0;
    let eventCount = 0;

    if (lastEvent && lastEvent.duration) {
      totalRunTime = lastEvent.duration;
      eventCount = 1;
    }

    const estimatedWaterUsage = totalRunTime * 0.1; // 0.1 لتر/ثانية (قابل للتعديل)

    return {
      totalRunTime,
      eventCount,
      estimatedWaterUsage: estimatedWaterUsage.toFixed(2),
      averageRunTime: eventCount > 0 ? totalRunTime.toFixed(2) : 0
    };
  } catch (error) {
    console.error('❌ خطأ في حساب إحصائيات المضخة:', error.message);
    return {
      totalRunTime: 0,
      eventCount: 0,
      estimatedWaterUsage: '0',
      averageRunTime: 0
    };
  }
}

// ====================================
// 🔔 الاستماع لأحداث المضخة (آخر حالة فقط)
// ====================================
export function listenToPumpEvents(plotId, callback) {
  try {
    const userId = getCurrentUserId();
    if (!userId) throw new Error('المستخدم غير مسجل');

    const eventsRef = getPumpEventsRef();

    const unsubscribe = onValue(eventsRef, (snapshot) => {
      if (snapshot.exists()) {
        console.log('📡 تحديث حالة المضخة:', plotId);
        callback(snapshot.val());
      } else {
        callback({ status: 'off', mode: 'manual' });
      }
    });

    return unsubscribe;
  } catch (error) {
    console.error('❌ خطأ في الاستماع لأحداث المضخة:', error.message);
    return () => { };
  }
}

console.log('✓ Firebase Pump Module Loaded');