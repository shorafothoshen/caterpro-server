import type { ObjectId } from "mongodb";

export type Role = "customer" | "manager" | "admin";
export type BookingStatus =
  | "pending"
  | "confirmed"
  | "preparation"
  | "in-progress"
  | "completed"
  | "rejected"
  | "cancelled";
export type PaymentStatus = "unpaid" | "pending" | "paid" | "failed" | "refunded";

export interface MenuItem {
  name: string;
  description: string;
  foodCategory: string;
  image?: string;
}

export interface CategoryDoc {
  _id: string;
  name: string;
  slug: string;
  description: string;
  image: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface PackageDoc {
  _id: string | ObjectId;
  name: string;
  description: string;
  category: string;
  image: string;
  images: string[];
  pricePerPerson: number;
  minGuests: number;
  menuItems: MenuItem[];
  managerId: string;
  managerName: string;
  businessName: string;
  location: string;
  rating: number;
  totalReviews: number;
  totalBookings: number;
  isFeatured: boolean;
  isAvailable: boolean;
  isVisible: boolean;
  additionalInfo?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface BookingDoc {
  _id?: ObjectId;
  customerId: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  managerId: string;
  managerName: string;
  businessName: string;
  packageId: string;
  packageName: string;
  packageImage: string;
  category: string;
  eventType: string;
  eventDate: string;
  location: string;
  guestCount: number;
  specialInstructions: string;
  pricePerPerson: number;
  totalAmount: number;
  status: BookingStatus;
  paymentStatus: PaymentStatus;
  packageSnapshot: {
    name: string;
    category: string;
    image: string;
    pricePerPerson: number;
    minGuests: number;
    menuItems: MenuItem[];
  };
  statusHistory: { status: BookingStatus; at: Date; by: string }[];
  createdAt: Date;
  updatedAt: Date;
}

export interface PaymentDoc {
  _id?: ObjectId;
  bookingId: string;
  customerId: string;
  customerName: string;
  managerId: string;
  managerName: string;
  businessName: string;
  amount: number;
  currency: string;
  method: string;
  stripeSessionId: string;
  tranId: string;
  status: PaymentStatus;
  paidAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ReviewDoc {
  _id?: ObjectId;
  bookingId: string;
  packageId: string;
  customerId: string;
  customerName: string;
  rating: number;
  comment: string;
  createdAt: Date;
  updatedAt: Date;
}

/** BetterAuth user collection, created by the client app. */
export interface UserDoc {
  _id: ObjectId | string;
  name?: string;
  email?: string;
  emailVerified?: boolean;
  image?: string;
  role?: Role;
  phone?: string;
  businessName?: string;
  businessDescription?: string;
  address?: string;
  isActive?: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}

export type ContactStatus = "new" | "read" | "replied";

export interface ContactMessageDoc {
  _id?: ObjectId;
  name: string;
  email: string;
  subject: string;
  message: string;
  status: ContactStatus;
  createdAt: Date;
  updatedAt: Date;
}
