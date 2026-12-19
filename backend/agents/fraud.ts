import { getHistory, listCases } from "@backend/services/db";
import { DUPLICATE_HASH_THRESHOLD, hammingDistance } from "@backend/services/hash";
import type {
  DamageResult,
  FraudFlag,
  FraudResult,
  Order,
  ReturnRequest,
} from "@backend/types";

const HIGH_VALUE_THRESHOLD = 500;
const MS_PER_DAY = 1000 * 60 * 60 * 24;

export function runFraudDetection(
  req: ReturnRequest,
  order: Order,
  damage: DamageResult,
  imageHashes: string[],
  invoiceMismatch: boolean,
  now: Date = new Date()
): FraudResult {
  const history = getHistory();
  const existingCases = listCases().filter((c) => !c.synthetic);
  const flags: FraudFlag[] = [];
  let matchedImageInfo: FraudResult["matchedImageInfo"];

  // 1. DUPLICATE_IMAGE (+40): compare uploaded hashes vs history + prior cases (different order)
  let duplicateFound: { orderId: string; dist: number } | null = null;
  for (const hash of imageHashes) {
    if (!hash || hash === "0000000000000000") continue;

    for (const h of history) {
      if (h.orderId === order.id) continue;
      for (const prevHash of h.imageHashes) {
        const dist = hammingDistance(hash, prevHash);
        if (dist <= DUPLICATE_HASH_THRESHOLD) {
          if (!duplicateFound || dist < duplicateFound.dist) {
            duplicateFound = { orderId: h.orderId, dist };
          }
        }
      }
    }

    if (!duplicateFound) {
      for (const c of existingCases) {
        if (c.request.orderId === order.id) continue;
        for (const prevHash of c.imageHashes) {
          const dist = hammingDistance(hash, prevHash);
          if (dist <= DUPLICATE_HASH_THRESHOLD) {
            if (!duplicateFound || dist < duplicateFound.dist) {
              duplicateFound = { orderId: c.request.orderId, dist };
            }
          }
        }
      }
    }
  }

  if (duplicateFound) {
    matchedImageInfo = {
      matchedOrderId: duplicateFound.orderId,
      hammingDistance: duplicateFound.dist,
    };
    flags.push({
      code: "DUPLICATE_IMAGE",
      weight: 40,
      detail: `Perceptual dHash matched prior claim on ${duplicateFound.orderId} (Hamming distance ${duplicateFound.dist} <= ${DUPLICATE_HASH_THRESHOLD}).`,
    });
  }

  // 2. DUPLICATE_SERIAL (+35)
  const serialMatch = history.find(
    (h) => h.serial === order.serial && h.orderId !== order.id
  );
  if (serialMatch) {
    flags.push({
      code: "DUPLICATE_SERIAL",
      weight: 35,
      detail: `Serial ${order.serial} was previously returned under ${serialMatch.orderId} on ${serialMatch.date}.`,
    });
  }

  // 3. HIGH_RETURN_RATE (+20): >30% of orders (with >=2 prior returns) or >= 3 returns in 90 days
  const cutoff90 = now.getTime() - 90 * MS_PER_DAY;
  const recentCustomerReturns = history.filter((h) => {
    const t = new Date(`${h.date}T00:00:00Z`).getTime();
    return h.customerId === order.customerId && h.orderId !== order.id && t >= cutoff90;
  });
  const totalWithThis = recentCustomerReturns.length + 1;
  const returnRate =
    order.totalOrdersByCustomer > 0
      ? totalWithThis / order.totalOrdersByCustomer
      : 0;
  if (
    recentCustomerReturns.length >= 3 ||
    (recentCustomerReturns.length >= 2 && returnRate > 0.3)
  ) {
    flags.push({
      code: "HIGH_RETURN_RATE",
      weight: 20,
      detail: `Customer has ${recentCustomerReturns.length} prior return${recentCustomerReturns.length === 1 ? "" : "s"} in 90 days (${Math.round(returnRate * 100)}% of ${order.totalOrdersByCustomer} orders including this request).`,
    });
  }

  // 4. QUICK_RETURN_HIGH_VALUE (+10): within 24h of delivery & price > $500
  const deliveryTs = new Date(`${order.deliveryDate}T00:00:00Z`).getTime();
  const hoursSinceDelivery = (now.getTime() - deliveryTs) / (1000 * 60 * 60);
  if (hoursSinceDelivery <= 36 && order.price > HIGH_VALUE_THRESHOLD) {
    flags.push({
      code: "QUICK_RETURN_HIGH_VALUE",
      weight: 10,
      detail: `High-value item ($${order.price} > $${HIGH_VALUE_THRESHOLD}) claimed within 24 hours of delivery (${order.deliveryDate}).`,
    });
  }

  // 5. CLAIM_PHOTO_MISMATCH (+25)
  if (!damage.descriptionMatchesImage) {
    flags.push({
      code: "CLAIM_PHOTO_MISMATCH",
      weight: 25,
      detail: "Vision analysis found uploaded photo does not support the customer's written damage claim.",
    });
  }

  // 6. INVOICE_MISMATCH (+30)
  if (invoiceMismatch) {
    flags.push({
      code: "INVOICE_MISMATCH",
      weight: 30,
      detail: `Submitted invoice "${req.invoiceNumber}" does not match order invoice "${order.invoiceNumber}".`,
    });
  }

  // 7. SHARED_ADDRESS_CLUSTER (+15): same address/device across >= 3 customers with returns
  const clusterCustomers = new Set<string>();
  for (const h of history) {
    if (h.addressId === order.addressId || h.deviceId === order.deviceId) {
      clusterCustomers.add(h.customerId);
    }
  }
  clusterCustomers.add(order.customerId);
  if (clusterCustomers.size >= 3) {
    flags.push({
      code: "SHARED_ADDRESS_CLUSTER",
      weight: 15,
      detail: `Address/device cluster (${order.addressId}) linked across ${clusterCustomers.size} distinct accounts with returns.`,
    });
  }

  const rawScore = flags.reduce((sum, f) => sum + f.weight, 0);
  const riskScore = Math.min(100, rawScore);
  const level: FraudResult["level"] =
    riskScore >= 60 ? "high" : riskScore >= 30 ? "medium" : "low";

  return {
    riskScore,
    level,
    flags,
    matchedImageInfo,
  };
}
