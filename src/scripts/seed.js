import { connectDatabase, disconnectDatabase } from '../config/database.js'
import '../config/env.js'
import { Category, Coupon, Product, User } from '../models/index.js'
import { ROLES } from '../constants/index.js'
import { categories as seedCategories } from '../../../src/data/categories.js'
import { products as seedProducts } from '../../../src/data/products.js'

const nextYear = new Date()
nextYear.setFullYear(nextYear.getFullYear() + 1)

const seedCoupons = [
  {
    code: 'FRESH10',
    description: '10% off on orders above ₹299 (max discount ₹150)',
    discountType: 'percent',
    discountValue: 10,
    minimumOrderAmount: 299,
    maximumDiscount: 150,
    expiryDate: nextYear,
    usageLimit: 1000,
    isActive: true,
  },
  {
    code: 'WELCOME20',
    description: '20% off on orders above ₹499 (max discount ₹250)',
    discountType: 'percent',
    discountValue: 20,
    minimumOrderAmount: 499,
    maximumDiscount: 250,
    expiryDate: nextYear,
    usageLimit: 500,
    isActive: true,
  },
  {
    code: 'SAVE50',
    description: 'Flat ₹50 off on orders above ₹399',
    discountType: 'flat',
    discountValue: 50,
    minimumOrderAmount: 399,
    maximumDiscount: 50,
    expiryDate: nextYear,
    usageLimit: 1000,
    isActive: true,
  },
]

async function seed() {
  await connectDatabase()

  // 1. Seed Categories (idempotent upsert by slug)
  const categoryMap = new Map()
  for (const cat of seedCategories) {
    const doc = await Category.findOneAndUpdate(
      { slug: cat.slug },
      {
        $set: {
          name: cat.name,
          slug: cat.slug,
          description: cat.description || '',
          image: cat.image || '',
          icon: cat.icon || 'Leaf',
          tint: cat.tint || '#DCFCE7',
          isActive: true,
        },
      },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    )
    categoryMap.set(cat.slug, doc._id)
  }
  console.log(`[SEED] Categories upserted: ${categoryMap.size}`)

  // 2. Seed Products (idempotent upsert by slug)
  let productCount = 0
  for (const item of seedProducts) {
    const categoryId = categoryMap.get(item.category)
    if (!categoryId) {
      console.warn(`[SEED] Skipping product ${item.slug}: category "${item.category}" not found`)
      continue
    }

    const mrp = Math.max(item.originalPrice || item.price, item.price)
    const sale = item.price < mrp ? item.price : null
    const images =
      Array.isArray(item.gallery) && item.gallery.length > 0
        ? item.gallery
        : [item.image]

    await Product.findOneAndUpdate(
      { slug: item.slug },
      {
        $set: {
          name: item.name,
          slug: item.slug,
          description: item.description,
          brand: item.brand,
          category: categoryId,
          images,
          price: mrp,
          discountPrice: sale,
          stock: typeof item.stock === 'number' ? item.stock : 25,
          unit: item.unit,
          rating: item.rating || 4.5,
          numReviews: item.reviews || 0,
          badge: item.badge || '',
          dealType: item.dealType || null,
          origin: item.origin || '',
          shelfLife: item.shelfLife || '',
          highlights: item.highlights || [],
          nutrition: item.nutrition || null,
          isFeatured: Boolean(item.featured),
          isBestSeller: Boolean(item.bestSeller),
          isActive: true,
        },
      },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    )
    productCount += 1
  }
  console.log(`[SEED] Products upserted: ${productCount}`)

  // 3. Seed Coupons (preserve usedCount on re-seed)
  for (const coupon of seedCoupons) {
    await Coupon.findOneAndUpdate(
      { code: coupon.code },
      {
        $set: {
          description: coupon.description,
          discountType: coupon.discountType,
          discountValue: coupon.discountValue,
          minimumOrderAmount: coupon.minimumOrderAmount,
          maximumDiscount: coupon.maximumDiscount,
          expiryDate: coupon.expiryDate,
          usageLimit: coupon.usageLimit,
          isActive: coupon.isActive,
        },
        $setOnInsert: {
          usedCount: 0,
        },
      },
      { new: true, upsert: true }
    )
  }
  console.log(`[SEED] Coupons upserted: ${seedCoupons.length}`)

  // 4. Optional Admin User (ONLY if env vars are explicitly provided)
  const adminEmail = process.env.SEED_ADMIN_EMAIL?.trim().toLowerCase()
  const adminPassword = process.env.SEED_ADMIN_PASSWORD?.trim()
  if (adminEmail && adminPassword) {
    if (adminPassword.length < 8) {
      throw new Error('SEED_ADMIN_PASSWORD must be at least 8 characters long')
    }
    const existingAdmin = await User.findOne({ email: adminEmail })
    if (!existingAdmin) {
      await User.create({
        firstName: process.env.SEED_ADMIN_FIRST_NAME || 'FreshMart',
        lastName: process.env.SEED_ADMIN_LAST_NAME || 'Admin',
        email: adminEmail,
        password: adminPassword,
        role: ROLES.ADMIN,
        isVerified: true,
        isActive: true,
      })
      console.log(`[SEED] Admin user created: ${adminEmail}`)
    } else if (existingAdmin.role !== ROLES.ADMIN) {
      existingAdmin.role = ROLES.ADMIN
      await existingAdmin.save()
      console.log(`[SEED] Existing user promoted to admin: ${adminEmail}`)
    } else {
      console.log(`[SEED] Admin user already exists: ${adminEmail}`)
    }
  } else {
    console.log(
      '[SEED] Admin user skipped (set SEED_ADMIN_EMAIL & SEED_ADMIN_PASSWORD in backend/.env to create one).'
    )
  }

  // Final DB counts
  const [totalCategories, totalProducts, totalCoupons] = await Promise.all([
    Category.countDocuments(),
    Product.countDocuments(),
    Coupon.countDocuments(),
  ])
  console.log(
    `[SEED] Totals in MongoDB -> categories: ${totalCategories}, products: ${totalProducts}, coupons: ${totalCoupons}`
  )
}

seed()
  .catch((err) => {
    console.error('[SEED] Failed:', err.message)
    process.exitCode = 1
  })
  .finally(async () => {
    await disconnectDatabase()
  })

