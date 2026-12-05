'use client'

import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import {
  Plus,
  Edit,
  Trash2,
  Layers,
  X,
  Ban,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  Search,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  PackagePlus,
  SlidersHorizontal,
  Package,
  ArrowLeft,
  Radio,
} from 'lucide-react'
import { supabase } from '../supabase'
import { logAuditEvent } from '../lib/auditLogger'
import { getCurrentAuditActor } from '../lib/currentActor'

const PRESET_EMOJIS = ['🍾', '🍺', '🥃', '🧊', '🥤', '🍷', '🍸', '🍟', '🍗', '🍕', '🍉', '⚡', '🍹', '🥜']

interface InventoryManagerProps {
  backHref?: string
  backLabel?: string
  defaultTab?: 'products' | 'categories' | 'stocks'
}

export default function InventoryManager({
  backHref,
  backLabel = 'กลับ',
  defaultTab = 'products',
}: InventoryManagerProps) {
  const router = useRouter()

  const [categories, setCategories] = useState<any[]>([])
  const [products, setProducts] = useState<any[]>([])
  const [stocks, setStocks] = useState<any[]>([])

  const [loadingCats, setLoadingCats] = useState(true)
  const [loadingProds, setLoadingProds] = useState(true)
  const [loadingStocks, setLoadingStocks] = useState(true)
  const [realtimeConnected, setRealtimeConnected] = useState(false)

  const [activeTab, setActiveTab] = useState<'products' | 'categories' | 'stocks'>(defaultTab)

  // --- SEARCH & SORT STATE (Products) ---
  const [searchQuery, setSearchQuery] = useState('')
  const [sortField, setSortField] = useState<'name' | 'category' | 'normalPrice' | 'tournamentPrice'>('name')
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc')

  // --- SEARCH, FILTER & SORT STATE (Stocks) ---
  const [stockSearchQuery, setStockSearchQuery] = useState('')
  const [stockFilter, setStockFilter] = useState<'all' | 'low_stock' | 'out_of_stock'>('all')
  const [stockSortField, setStockSortField] = useState<'name' | 'category' | 'currentQty' | 'minimumQty' | 'status'>('name')
  const [stockSortDirection, setStockSortDirection] = useState<'asc' | 'desc'>('asc')

  // Product Modal State
  const [openProductModal, setOpenProductModal] = useState(false)
  const [editingProduct, setEditingProduct] = useState<any>(null)
  const [prodName, setProdName] = useState('')
  const [prodCategoryId, setProdCategoryId] = useState<string>('')
  const [prodNormalPrice, setProdNormalPrice] = useState('')
  const [prodTournamentPrice, setProdTournamentPrice] = useState('')

  // Category Modal State
  const [openCatModal, setOpenCatModal] = useState(false)
  const [editingCat, setEditingCat] = useState<any>(null)
  const [catName, setCatName] = useState('')
  const [catIcon, setCatIcon] = useState('🍾')

  // Stock Modal State (Stock In / Adjust)
  const [stockModal, setStockModal] = useState<{
    isOpen: boolean
    mode: 'in' | 'adjust' | null
    product: any | null
  }>({
    isOpen: false,
    mode: null,
    product: null,
  })
  const [stockInputQty, setStockInputQty] = useState('')
  const [stockNote, setStockNote] = useState('')

  // Delete Modal State
  const [deleteModal, setDeleteModal] = useState<{
    isOpen: boolean
    type: 'product' | 'category' | null
    id: string | null
    name: string
  }>({
    isOpen: false,
    type: null,
    id: null,
    name: '',
  })

  const fetchCategories = async (silent = false) => {
    if (!silent) setLoadingCats(true)
    try {
      const { data, error } = await supabase
        .from('categories')
        .select('*')
        .order('sort_order', { ascending: true })

      if (error) {
        console.error('Error fetching categories:', error.message)
      } else if (data) {
        const formatted = data.map((item: any) => ({
          id: item.id,
          name: item.name,
          icon: item.icon,
          color: item.color || 'from-amber-500 to-orange-600',
          sortOrder: item.sort_order ?? 0,
          isActive: item.is_active ?? true,
        }))
        setCategories(formatted)
        if (formatted.length > 0 && !prodCategoryId) {
          setProdCategoryId(formatted[0].id)
        }
      }
    } catch (err) {
      console.error('Unexpected error fetching categories:', err)
    } finally {
      if (!silent) setLoadingCats(false)
    }
  }

  const fetchProducts = async (silent = false) => {
    if (!silent) setLoadingProds(true)
    try {
      const { data, error } = await supabase
        .from('products')
        .select('*')

      if (error) {
        console.error('Error fetching products:', error.message)
      } else if (data) {
        const formatted = data.map((item: any) => ({
          id: item.id,
          categoryId: item.category_id,
          name: item.name,
          normalPrice: item.normal_price ?? 0,
          tournamentPrice: item.tournament_price ?? item.normal_price ?? 0,
          isActive: item.is_active ?? true,
        }))
        setProducts(formatted)
      }
    } catch (err) {
      console.error('Unexpected error fetching products:', err)
    } finally {
      if (!silent) setLoadingProds(false)
    }
  }

  const fetchStocks = async (silent = false) => {
    if (!silent) setLoadingStocks(true)
    try {
      const { data, error } = await supabase
        .from('stocks')
        .select('*')

      if (error) {
        console.error('Error fetching stocks:', error.message)
      } else if (data) {
        const formatted = data.map((item: any) => ({
          id: item.id,
          productId: item.product_id,
          currentQty: item.current_qty ?? 0,
          minimumQty: item.minimum_qty ?? 5,
          lastAdjustedAt: item.last_adjusted_at,
        }))
        setStocks(formatted)
      }
    } catch (err) {
      console.error('Unexpected error fetching stocks:', err)
    } finally {
      if (!silent) setLoadingStocks(false)
    }
  }

  useEffect(() => {
    fetchCategories()
    fetchProducts()
    fetchStocks()

    const channel = supabase
      .channel(`inventory-realtime-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'stocks' },
        () => {
          fetchStocks(true)
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'products' },
        () => {
          fetchProducts(true)
          fetchStocks(true)
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'categories' },
        () => {
          fetchCategories(true)
        }
      )
      .subscribe((status) => {
        setRealtimeConnected(status === 'SUBSCRIBED')
      })

    return () => {
      setRealtimeConnected(false)
      supabase.removeChannel(channel)
    }
  }, [])

  // --- HANDLERS: Product ---
  const handleOpenAddProduct = () => {
    setEditingProduct(null)
    setProdName('')
    setProdCategoryId(categories[0]?.id || '')
    setProdNormalPrice('')
    setProdTournamentPrice('')
    setOpenProductModal(true)
  }

  const handleOpenEditProduct = (prod: any) => {
    setEditingProduct(prod)
    setProdName(prod.name)
    setProdCategoryId(prod.categoryId)
    setProdNormalPrice(String(prod.normalPrice))
    setProdTournamentPrice(String(prod.tournamentPrice))
    setOpenProductModal(true)
  }

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!prodName.trim() || !prodNormalPrice) return

    const payload = {
      name: prodName.trim(),
      category_id: prodCategoryId,
      normal_price: Number(prodNormalPrice),
      tournament_price: prodTournamentPrice ? Number(prodTournamentPrice) : Number(prodNormalPrice),
      is_active: true,
      updated_at: new Date().toISOString(),
    }

    let savedProductId = ''

    if (editingProduct) {
      const { error } = await supabase
        .from('products')
        .update(payload)
        .eq('id', editingProduct.id)

      if (error) {
        alert('เกิดข้อผิดพลาดในการแก้ไขสินค้า: ' + error.message)
        return
      }
      savedProductId = editingProduct.id

      const actor = await getCurrentAuditActor()
      const priceChanged =
        Number(editingProduct.normalPrice) !== payload.normal_price ||
        Number(editingProduct.tournamentPrice) !== payload.tournament_price

      await logAuditEvent({
        severity: priceChanged ? 'alert' : 'normal',
        action: priceChanged ? 'PRICE_CHANGE' : 'UPDATE_PRODUCT',
        actor,
        entityType: 'product',
        entityId: String(editingProduct.id),
        targetName: payload.name,
        description: priceChanged
          ? `แก้ไขราคาสินค้า "${payload.name}" (ปกติ ${editingProduct.normalPrice} -> ${payload.normal_price}, Tournament ${editingProduct.tournamentPrice} -> ${payload.tournament_price})`
          : `แก้ไขข้อมูลสินค้า "${payload.name}"`,
        oldValue: {
          name: editingProduct.name,
          normal_price: editingProduct.normalPrice,
          tournament_price: editingProduct.tournamentPrice,
        },
        newValue: {
          name: payload.name,
          normal_price: payload.normal_price,
          tournament_price: payload.tournament_price,
        },
      })
    } else {
      const { data, error } = await supabase
        .from('products')
        .insert([payload])
        .select()

      if (error) {
        alert('เกิดข้อผิดพลาดในการเพิ่มสินค้า: ' + error.message)
        return
      }
      if (data && data[0]) {
        savedProductId = data[0].id
        await supabase.from('stocks').insert([{
          product_id: savedProductId,
          current_qty: 0,
          minimum_qty: 5,
        }])
      }

      const actor = await getCurrentAuditActor()
      await logAuditEvent({
        severity: 'normal',
        action: 'CREATE_PRODUCT',
        actor,
        entityType: 'product',
        entityId: savedProductId || null,
        targetName: payload.name,
        description: `เพิ่มสินค้าใหม่ "${payload.name}" (ราคาปกติ ${payload.normal_price} ฿)`,
        newValue: payload,
      })
    }

    setOpenProductModal(false)
    fetchProducts(true)
    fetchStocks(true)
  }

  const handleToggleProductStatus = async (id: string, currentStatus: boolean) => {
    const newStatus = !currentStatus
    const { error } = await supabase
      .from('products')
      .update({ is_active: newStatus, updated_at: new Date().toISOString() })
      .eq('id', id)

    if (error) {
      alert('ไม่สามารถเปลี่ยนสถานะได้: ' + error.message)
    } else {
      fetchProducts(true)
    }
  }

  // --- HANDLERS: Category ---
  const handleOpenAddCat = () => {
    setEditingCat(null)
    setCatName('')
    setCatIcon('🍾')
    setOpenCatModal(true)
  }

  const handleOpenEditCat = (cat: any) => {
    setEditingCat(cat)
    setCatName(cat.name)
    setCatIcon(cat.icon)
    setOpenCatModal(true)
  }

  const handleSaveCat = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!catName.trim()) return

    if (editingCat) {
      const { error } = await supabase
        .from('categories')
        .update({ name: catName.trim(), icon: catIcon, updated_at: new Date().toISOString() })
        .eq('id', editingCat.id)

      if (error) {
        alert('เกิดข้อผิดพลาดในการแก้ไข: ' + error.message)
        return
      }
    } else {
      const newSortOrder = categories.length + 1
      const { error } = await supabase
        .from('categories')
        .insert([{ name: catName.trim(), icon: catIcon, color: 'from-amber-500 to-orange-600', sort_order: newSortOrder, is_active: true }])

      if (error) {
        alert('เกิดข้อผิดพลาดในการเพิ่ม: ' + error.message)
        return
      }
    }
    setOpenCatModal(false)
    fetchCategories(true)
  }

  const handleToggleCatStatus = async (id: string, currentStatus: boolean) => {
    const newStatus = !currentStatus
    const { error } = await supabase
      .from('categories')
      .update({ is_active: newStatus, updated_at: new Date().toISOString() })
      .eq('id', id)

    if (!error) fetchCategories(true)
  }

  // --- HANDLERS: Stock (IN / ADJUST / MIN QTY) ---
  const handleOpenStockModal = (product: any, mode: 'in' | 'adjust') => {
    const currentStock = stocks.find(s => s.productId === product.id)?.currentQty || 0
    setStockModal({
      isOpen: true,
      mode,
      product,
    })
    setStockInputQty(mode === 'adjust' ? String(currentStock) : '')
    setStockNote(mode === 'in' ? 'รับสินค้าเข้าสต็อก' : 'ปรับปรุงยอดสต็อก')
  }

  const handleUpdateMinimumQty = async (productId: string, newMinQty: number) => {
    setStocks(prev => prev.map(s => s.productId === productId ? { ...s, minimumQty: newMinQty } : s))

    const existingStock = stocks.find(s => s.productId === productId)
    if (existingStock) {
      await supabase
        .from('stocks')
        .update({ minimum_qty: newMinQty, updated_at: new Date().toISOString() })
        .eq('product_id', productId)
    } else {
      await supabase
        .from('stocks')
        .insert([{ product_id: productId, current_qty: 0, minimum_qty: newMinQty }])
    }
  }

  const handleSaveStock = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!stockModal.product || stockInputQty === '') return

    const product = stockModal.product
    const existingStock = stocks.find(s => s.productId === product.id)
    const currentQty = existingStock ? existingStock.currentQty : 0
    const inputVal = Number(stockInputQty)

    let newQty = 0
    let movementType = ''
    let qtyChange = 0

    if (stockModal.mode === 'in') {
      if (inputVal <= 0) return alert('กรุณากรอกจำนวนมากกว่า 0')
      qtyChange = inputVal
      newQty = currentQty + inputVal
      movementType = 'IN'
    } else {
      if (inputVal < 0) return alert('จำนวนสต็อกต้องไม่ติดลบ')
      newQty = inputVal
      qtyChange = newQty - currentQty
      movementType = 'ADJUST'
    }

    if (existingStock) {
      const { error: stockErr } = await supabase
        .from('stocks')
        .update({
          current_qty: newQty,
          last_adjusted_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq('product_id', product.id)

      if (stockErr) {
        alert('อัปเดตสต็อกไม่สำเร็จ: ' + stockErr.message)
        return
      }
    } else {
      const { error: stockErr } = await supabase
        .from('stocks')
        .insert([{
          product_id: product.id,
          current_qty: newQty,
          minimum_qty: 5,
          last_adjusted_at: new Date().toISOString(),
        }])

      if (stockErr) {
        alert('สร้างข้อมูลสต็อกไม่สำเร็จ: ' + stockErr.message)
        return
      }
    }

    await supabase.from('stock_movements').insert([{
      product_id: product.id,
      type: movementType,
      quantity: Math.abs(qtyChange),
      balance_before: currentQty,
      balance_after: newQty,
      note: stockNote.trim() || (movementType === 'IN' ? 'รับสินค้าเข้า' : 'ปรับสต็อกตรง'),
      created_at: new Date().toISOString(),
    }])

    const actor = await getCurrentAuditActor()
    const isAdjust = stockModal.mode === 'adjust'

    await logAuditEvent({
      severity: isAdjust ? 'alert' : 'normal',
      action: isAdjust ? 'STOCK_ADJUST' : 'STOCK_IN',
      actor,
      entityType: 'product',
      entityId: String(product.id),
      targetName: product.name,
      description: isAdjust
        ? `ปรับยอดสต็อก "${product.name}" จาก ${currentQty} เป็น ${newQty} (${stockNote.trim() || 'ไม่ระบุหมายเหตุ'})`
        : `รับสินค้า "${product.name}" เข้าสต็อก +${inputVal} (จาก ${currentQty} เป็น ${newQty})`,
      oldValue: {
        current_qty: currentQty,
      },
      newValue: {
        current_qty: newQty,
        delta: qtyChange,
        note: stockNote.trim() || null,
      },
    })

    setStockModal({ isOpen: false, mode: null, product: null })
    fetchStocks(true)
  }

  // --- DELETE HANDLER ---
  const confirmDelete = async () => {
    const actor = await getCurrentAuditActor()

    if (deleteModal.type === 'category' && deleteModal.id !== null) {
      const targetCat = categories.find((c) => c.id === deleteModal.id)
      const { error } = await supabase.from('categories').delete().eq('id', deleteModal.id)
      if (error) {
        alert('ลบหมวดหมู่ไม่สำเร็จ: ' + error.message)
      } else {
        await logAuditEvent({
          severity: 'alert',
          action: 'DELETE_CATEGORY',
          actor,
          entityType: 'category',
          entityId: String(deleteModal.id),
          targetName: deleteModal.name,
          description: `ลบหมวดหมู่สินค้า "${deleteModal.name}"`,
          oldValue: targetCat ?? { id: deleteModal.id, name: deleteModal.name },
        })
      }
      fetchCategories(true)
    } else if (deleteModal.type === 'product' && deleteModal.id !== null) {
      const targetProd = products.find((p) => p.id === deleteModal.id)
      const targetStock = stocks.find((s) => s.productId === deleteModal.id)

      await supabase.from('stocks').delete().eq('product_id', deleteModal.id)
      const { error } = await supabase.from('products').delete().eq('id', deleteModal.id)
      if (error) {
        alert('ลบสินค้าไม่สำเร็จ: ' + error.message)
      } else {
        await logAuditEvent({
          severity: 'alert',
          action: 'DELETE_PRODUCT',
          actor,
          entityType: 'product',
          entityId: String(deleteModal.id),
          targetName: deleteModal.name,
          description: `ลบสินค้า "${deleteModal.name}" ออกจากระบบ`,
          oldValue: {
            product: targetProd ?? { id: deleteModal.id, name: deleteModal.name },
            stock_current_qty: targetStock?.currentQty ?? 0,
          },
        })
      }
      fetchProducts(true)
      fetchStocks(true)
    }
    setDeleteModal({ isOpen: false, type: null, id: null, name: '' })
  }

  // --- FILTER & SORT LOGIC (Products) ---
  const handleSort = (field: 'name' | 'category' | 'normalPrice' | 'tournamentPrice') => {
    if (sortField === field) {
      setSortDirection(prev => prev === 'asc' ? 'desc' : 'asc')
    } else {
      setSortField(field)
      setSortDirection('asc')
    }
  }

  const filteredProducts = products.filter(prod => {
    const cat = categories.find(c => c.id === prod.categoryId)
    const q = searchQuery.toLowerCase()
    const matchName = prod.name.toLowerCase().includes(q)
    const matchCat = cat ? cat.name.toLowerCase().includes(q) : false
    return matchName || matchCat
  })

  const sortedProducts = [...filteredProducts].sort((a, b) => {
    let valA: any = ''
    let valB: any = ''

    if (sortField === 'name') {
      valA = a.name
      valB = b.name
    } else if (sortField === 'category') {
      valA = categories.find(c => c.id === a.categoryId)?.name || ''
      valB = categories.find(c => c.id === b.categoryId)?.name || ''
    } else if (sortField === 'normalPrice') {
      valA = a.normalPrice
      valB = b.normalPrice
    } else if (sortField === 'tournamentPrice') {
      valA = a.tournamentPrice
      valB = b.tournamentPrice
    }

    if (valA < valB) return sortDirection === 'asc' ? -1 : 1
    if (valA > valB) return sortDirection === 'asc' ? 1 : -1
    return 0
  })

  // --- FILTER & SORT LOGIC (Stocks) ---
  const handleStockSort = (field: 'name' | 'category' | 'currentQty' | 'minimumQty' | 'status') => {
    if (stockSortField === field) {
      setStockSortDirection(prev => prev === 'asc' ? 'desc' : 'asc')
    } else {
      setStockSortField(field)
      setStockSortDirection('asc')
    }
  }

  const filteredStocks = products.filter(prod => {
    const cat = categories.find(c => c.id === prod.categoryId)
    const q = stockSearchQuery.toLowerCase()
    const matchName = prod.name.toLowerCase().includes(q)
    const matchCat = cat ? cat.name.toLowerCase().includes(q) : false

    const st = stocks.find(s => s.productId === prod.id)
    const qty = st ? st.currentQty : 0
    const minQty = st ? st.minimumQty : 5

    if (stockFilter === 'low_stock') {
      return (matchName || matchCat) && qty <= minQty
    } else if (stockFilter === 'out_of_stock') {
      return (matchName || matchCat) && qty === 0
    }
    return matchName || matchCat
  })

  const sortedStocks = [...filteredStocks].sort((a, b) => {
    const catA = categories.find(c => c.id === a.categoryId)?.name || ''
    const catB = categories.find(c => c.id === b.categoryId)?.name || ''
    const stA = stocks.find(s => s.productId === a.id)
    const stB = stocks.find(s => s.productId === b.id)
    const qtyA = stA ? stA.currentQty : 0
    const qtyB = stB ? stB.currentQty : 0
    const minA = stA ? stA.minimumQty : 5
    const minB = stB ? stB.minimumQty : 5

    let valA: any = ''
    let valB: any = ''

    if (stockSortField === 'name') {
      valA = a.name
      valB = b.name
    } else if (stockSortField === 'category') {
      valA = catA
      valB = catB
    } else if (stockSortField === 'currentQty') {
      valA = qtyA
      valB = qtyB
    } else if (stockSortField === 'minimumQty') {
      valA = minA
      valB = minB
    } else if (stockSortField === 'status') {
      const getStatusRank = (q: number, m: number) => (q === 0 ? 0 : q <= m ? 1 : 2)
      valA = getStatusRank(qtyA, minA)
      valB = getStatusRank(qtyB, minB)
    }

    if (valA < valB) return stockSortDirection === 'asc' ? -1 : 1
    if (valA > valB) return stockSortDirection === 'asc' ? 1 : -1
    return 0
  })

  return (
    <div className="min-h-screen w-full bg-slate-950 text-white">
      <div className="w-full max-w-7xl mx-auto space-y-5 pb-12 pt-4 px-4 sm:px-6 lg:px-8">
        {/* ส่วนหัวข้อหลัก */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-6 shadow-xl space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-2 flex-wrap mb-1">
                {backHref && (
                  <button
                    type="button"
                    onClick={() => router.push(backHref)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold transition cursor-pointer whitespace-nowrap"
                  >
                    <ArrowLeft size={14} className="shrink-0" />
                    <span>{backLabel}</span>
                  </button>
                )}
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold border whitespace-nowrap ${
                    realtimeConnected
                      ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                      : 'bg-slate-800 text-slate-400 border-slate-700'
                  }`}
                >
                  <Radio size={12} className={realtimeConnected ? 'animate-pulse' : ''} />
                  <span>{realtimeConnected ? 'Realtime Live' : 'กำลังเชื่อม Realtime'}</span>
                </span>
              </div>
              <h1 className="text-lg sm:text-2xl font-bold bg-gradient-to-r from-amber-400 to-orange-500 bg-clip-text text-transparent leading-snug">
                จัดการสต็อกและสินค้า (Product &amp; Inventory)
              </h1>
              <p className="text-slate-400 text-xs sm:text-sm leading-relaxed">
                จัดการรายการสินค้า ราคา หมวดหมู่ และตรวจสอบจำนวนสต็อกคงเหลือพร้อมรับเข้า-ปรับปรุง
              </p>
            </div>

            {activeTab === 'products' && (
              <button
                type="button"
                onClick={handleOpenAddProduct}
                className="w-full sm:w-auto px-4 py-2.5 bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold rounded-xl transition shadow-lg shadow-amber-500/20 inline-flex items-center justify-center gap-1.5 text-xs sm:text-sm cursor-pointer whitespace-nowrap shrink-0"
              >
                <Plus size={16} className="shrink-0" />
                <span>เพิ่มสินค้า</span>
              </button>
            )}
            {activeTab === 'categories' && (
              <button
                type="button"
                onClick={handleOpenAddCat}
                className="w-full sm:w-auto px-4 py-2.5 bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold rounded-xl transition shadow-lg shadow-amber-500/20 inline-flex items-center justify-center gap-1.5 text-xs sm:text-sm cursor-pointer whitespace-nowrap shrink-0"
              >
                <Plus size={16} className="shrink-0" />
                <span>เพิ่มหมวดหมู่</span>
              </button>
            )}
          </div>

          {/* แถบสลับแท็บ */}
          <div className="bg-slate-950 p-1 rounded-xl border border-slate-800 grid grid-cols-3 gap-1">
            <button
              type="button"
              onClick={() => setActiveTab('products')}
              className={`px-2 sm:px-4 py-2 rounded-lg text-xs sm:text-sm font-medium transition cursor-pointer whitespace-nowrap truncate ${
                activeTab === 'products'
                  ? 'bg-amber-500 text-slate-950 font-bold shadow'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              สินค้าทั้งหมด
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('categories')}
              className={`px-2 sm:px-4 py-2 rounded-lg text-xs sm:text-sm font-medium transition cursor-pointer whitespace-nowrap truncate ${
                activeTab === 'categories'
                  ? 'bg-amber-500 text-slate-950 font-bold shadow'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              หมวดหมู่
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('stocks')}
              className={`px-2 sm:px-4 py-2 rounded-lg text-xs sm:text-sm font-medium transition cursor-pointer whitespace-nowrap truncate ${
                activeTab === 'stocks'
                  ? 'bg-amber-500 text-slate-950 font-bold shadow'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              สต็อกคงเหลือ
            </button>
          </div>
        </div>

        {/* --- TAB 1: รายการสินค้า (Products) --- */}
        {activeTab === 'products' && (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
            <div className="p-4 border-b border-slate-800 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
              <h3 className="font-bold text-slate-200 flex items-center gap-2 text-sm sm:text-base whitespace-nowrap">
                <Layers size={18} className="text-amber-400 shrink-0" />
                <span>รายการสินค้าทั้งหมด ({sortedProducts.length})</span>
              </h3>
              <div className="relative w-full sm:w-64 md:w-72 shrink-0">
                <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="ค้นหาชื่อสินค้า หรือ หมวดหมู่..."
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl pl-9 pr-3.5 py-2 text-xs sm:text-sm text-white focus:outline-none focus:border-amber-500"
                />
              </div>
            </div>

            <div className="w-full overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[580px]">
                <thead>
                  <tr className="bg-slate-950/60 text-slate-400 text-[11px] sm:text-xs border-b border-slate-800 uppercase tracking-wider select-none">
                    <th onClick={() => handleSort('name')} className="px-3 sm:px-4 py-3 cursor-pointer hover:text-amber-400 transition whitespace-nowrap">
                      <div className="flex items-center gap-1">
                        <span>ชื่อสินค้า</span>
                        {sortField === 'name' ? (sortDirection === 'asc' ? <ArrowUp size={13} /> : <ArrowDown size={13} />) : <ArrowUpDown size={13} className="opacity-40" />}
                      </div>
                    </th>
                    <th onClick={() => handleSort('category')} className="px-3 sm:px-4 py-3 cursor-pointer hover:text-amber-400 transition whitespace-nowrap">
                      <div className="flex items-center gap-1">
                        <span>หมวดหมู่</span>
                        {sortField === 'category' ? (sortDirection === 'asc' ? <ArrowUp size={13} /> : <ArrowDown size={13} />) : <ArrowUpDown size={13} className="opacity-40" />}
                      </div>
                    </th>
                    <th onClick={() => handleSort('normalPrice')} className="px-3 sm:px-4 py-3 text-right cursor-pointer hover:text-amber-400 transition whitespace-nowrap">
                      <div className="flex items-center justify-end gap-1">
                        <span>ราคาปกติ</span>
                        {sortField === 'normalPrice' ? (sortDirection === 'asc' ? <ArrowUp size={13} /> : <ArrowDown size={13} />) : <ArrowUpDown size={13} className="opacity-40" />}
                      </div>
                    </th>
                    <th onClick={() => handleSort('tournamentPrice')} className="px-3 sm:px-4 py-3 text-right cursor-pointer hover:text-amber-400 transition whitespace-nowrap">
                      <div className="flex items-center justify-end gap-1">
                        <span>TOURNAMENT</span>
                        {sortField === 'tournamentPrice' ? (sortDirection === 'asc' ? <ArrowUp size={13} /> : <ArrowDown size={13} />) : <ArrowUpDown size={13} className="opacity-40" />}
                      </div>
                    </th>
                    <th className="px-3 sm:px-4 py-3 text-center whitespace-nowrap">สถานะ</th>
                    <th className="px-3 sm:px-4 py-3 text-center whitespace-nowrap">จัดการ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 text-xs sm:text-sm">
                  {loadingProds ? (
                    <tr>
                      <td colSpan={6} className="text-center py-12 text-slate-500">
                        <div className="flex items-center justify-center gap-2">
                          <Loader2 size={20} className="animate-spin text-amber-500" />
                          <span>กำลังโหลดข้อมูลสินค้า...</span>
                        </div>
                      </td>
                    </tr>
                  ) : sortedProducts.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="text-center py-12 text-slate-500">
                        ไม่พบสินค้าในฐานข้อมูล
                      </td>
                    </tr>
                  ) : (
                    sortedProducts.map((prod) => {
                      const cat = categories.find(c => c.id === prod.categoryId)
                      return (
                        <tr key={prod.id} className={`hover:bg-slate-800/40 transition ${!prod.isActive ? 'opacity-60 bg-slate-950/40' : ''}`}>
                          <td className="px-3 sm:px-4 py-3 font-semibold text-slate-100 whitespace-nowrap">{prod.name}</td>
                          <td className="px-3 sm:px-4 py-3 whitespace-nowrap">
                            <span className="px-2.5 py-1 bg-slate-800 border border-slate-700 text-xs rounded-lg text-slate-300 inline-block">
                              {cat ? `${cat.icon} ${cat.name}` : 'ไม่ระบุ'}
                            </span>
                          </td>
                          <td className="px-3 sm:px-4 py-3 text-right font-mono font-bold text-slate-200 whitespace-nowrap">
                            {prod.normalPrice.toLocaleString()} ฿
                          </td>
                          <td className="px-3 sm:px-4 py-3 text-right font-mono font-bold text-amber-400 whitespace-nowrap">
                            {prod.tournamentPrice.toLocaleString()} ฿
                          </td>
                          <td className="px-3 sm:px-4 py-3 text-center whitespace-nowrap">
                            {prod.isActive ? (
                              <span className="px-2.5 py-0.5 bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 text-xs rounded-full font-medium inline-block">
                                เปิดขาย
                              </span>
                            ) : (
                              <span className="px-2.5 py-0.5 bg-red-500/10 text-red-400 border border-red-500/20 text-xs rounded-full font-medium inline-block">
                                บล็อกการขาย
                              </span>
                            )}
                          </td>
                          <td className="px-3 sm:px-4 py-3 text-center whitespace-nowrap">
                            <div className="inline-flex items-center justify-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleToggleProductStatus(prod.id, prod.isActive)}
                                className={`p-2 rounded-lg transition cursor-pointer shrink-0 ${prod.isActive ? 'bg-slate-800 hover:bg-amber-950/50 text-amber-400' : 'bg-slate-800 hover:bg-emerald-950/50 text-emerald-400'}`}
                                title={prod.isActive ? 'บล็อกการขาย' : 'เปิดใช้งาน'}
                              >
                                <Ban size={15} />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleOpenEditProduct(prod)}
                                className="p-2 bg-slate-800 hover:bg-slate-700 text-amber-400 rounded-lg transition cursor-pointer shrink-0"
                                title="แก้ไขสินค้า"
                              >
                                <Edit size={15} />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteModal({ isOpen: true, type: 'product', id: prod.id, name: prod.name })}
                                className="p-2 bg-slate-800 hover:bg-red-950/50 text-red-400 rounded-lg transition cursor-pointer shrink-0"
                                title="ลบสินค้า"
                              >
                                <Trash2 size={15} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      )
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* --- TAB 2: หมวดหมู่ (Categories) --- */}
        {activeTab === 'categories' && (
          <div>
            {loadingCats ? (
              <div className="flex flex-col items-center justify-center py-16 space-y-3 text-slate-400">
                <Loader2 size={36} className="animate-spin text-amber-500" />
                <p>กำลังโหลดข้อมูลหมวดหมู่...</p>
              </div>
            ) : categories.length === 0 ? (
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-10 text-center space-y-4 shadow-xl">
                <div className="w-16 h-16 bg-slate-800 rounded-2xl flex items-center justify-center mx-auto text-3xl">📦</div>
                <div>
                  <h3 className="text-lg font-bold text-slate-200">ยังไม่มีหมวดหมู่สินค้าในฐานข้อมูล</h3>
                  <p className="text-slate-400 text-sm mt-1">เริ่มต้นสร้างหมวดหมู่แรกของคุณได้เลย</p>
                </div>
                <button
                  type="button"
                  onClick={handleOpenAddCat}
                  className="px-5 py-2.5 bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold rounded-xl transition shadow-lg cursor-pointer inline-flex items-center gap-2"
                >
                  <Plus size={18} />
                  <span>เพิ่มหมวดหมู่แรก</span>
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
                {categories.map((cat) => (
                  <div key={cat.id} className={`border rounded-2xl p-4 sm:p-5 flex flex-col justify-between shadow-xl transition-all ${cat.isActive ? 'bg-slate-900 border-slate-800 hover:border-slate-700' : 'bg-slate-950/80 border-red-950/60 opacity-75'}`}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className={`w-12 h-12 rounded-2xl bg-gradient-to-br ${cat.color} flex items-center justify-center text-2xl shadow-lg shrink-0`}>
                          {cat.icon}
                        </div>
                        <div className="min-w-0">
                          <h4 className="font-bold text-slate-100 text-base truncate">{cat.name}</h4>
                          <p className="text-slate-400 text-xs mt-0.5">ลำดับ: {cat.sortOrder}</p>
                        </div>
                      </div>
                      <div className="shrink-0">
                        {cat.isActive ? (
                          <span className="px-2.5 py-1 bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 text-xs rounded-full font-semibold inline-flex items-center gap-1 whitespace-nowrap">
                            <CheckCircle2 size={12} /><span>ใช้งานอยู่</span>
                          </span>
                        ) : (
                          <span className="px-2.5 py-1 bg-red-500/10 text-red-400 border border-red-500/20 text-xs rounded-full font-semibold inline-flex items-center gap-1 whitespace-nowrap">
                            <Ban size={12} /><span>ปิดการขาย</span>
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="my-4 border-t border-slate-800/80"></div>
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => handleToggleCatStatus(cat.id, cat.isActive)}
                        className={`flex-1 py-2 px-3 rounded-xl text-xs font-semibold transition inline-flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap ${cat.isActive ? 'bg-red-500/10 hover:bg-red-500/20 text-red-400 border border-red-500/20' : 'bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border border-emerald-500/20'}`}
                      >
                        <Ban size={14} className="shrink-0" />
                        <span>{cat.isActive ? 'บล็อกการขาย' : 'เปิดใช้งาน'}</span>
                      </button>
                      <button type="button" onClick={() => handleOpenEditCat(cat)} className="p-2 bg-slate-800 hover:bg-slate-700 text-amber-400 rounded-xl transition cursor-pointer shrink-0" title="แก้ไข">
                        <Edit size={16} />
                      </button>
                      <button type="button" onClick={() => setDeleteModal({ isOpen: true, type: 'category', id: cat.id, name: cat.name })} className="p-2 bg-slate-800 hover:bg-red-950/60 text-red-400 rounded-xl transition cursor-pointer shrink-0" title="ลบ">
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* --- TAB 3: สต็อกคงเหลือ & รับเข้า-ปรับปรุง --- */}
        {activeTab === 'stocks' && (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
            <div className="p-4 border-b border-slate-800 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setStockFilter('all')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${stockFilter === 'all' ? 'bg-amber-500 text-slate-950' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'}`}
                >
                  ทั้งหมด ({products.length})
                </button>
                <button
                  type="button"
                  onClick={() => setStockFilter('low_stock')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap inline-flex items-center gap-1 ${stockFilter === 'low_stock' ? 'bg-amber-500 text-slate-950' : 'bg-amber-500/10 text-amber-400 border border-amber-500/20 hover:bg-amber-500/20'}`}
                >
                  <AlertTriangle size={13} className="shrink-0" />
                  <span>ใกล้หมด / หมด</span>
                </button>
                <button
                  type="button"
                  onClick={() => setStockFilter('out_of_stock')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${stockFilter === 'out_of_stock' ? 'bg-red-500 text-white' : 'bg-red-500/10 text-red-400 border border-red-500/20 hover:bg-red-500/20'}`}
                >
                  <span>หมดสต็อก (0)</span>
                </button>
              </div>

              <div className="relative w-full md:w-64 lg:w-72 shrink-0">
                <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={stockSearchQuery}
                  onChange={(e) => setStockSearchQuery(e.target.value)}
                  placeholder="ค้นหาชื่อสินค้า หรือ หมวดหมู่..."
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl pl-9 pr-3.5 py-2 text-xs sm:text-sm text-white focus:outline-none focus:border-amber-500"
                />
              </div>
            </div>

            <div className="w-full overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[640px]">
                <thead>
                  <tr className="bg-slate-950/60 text-slate-400 text-[11px] sm:text-xs border-b border-slate-800 uppercase tracking-wider select-none">
                    <th onClick={() => handleStockSort('name')} className="px-3 sm:px-4 py-3 cursor-pointer hover:text-amber-400 transition whitespace-nowrap">
                      <div className="flex items-center gap-1">
                        <span>สินค้า</span>
                        {stockSortField === 'name' ? (stockSortDirection === 'asc' ? <ArrowUp size={13} /> : <ArrowDown size={13} />) : <ArrowUpDown size={13} className="opacity-40" />}
                      </div>
                    </th>
                    <th onClick={() => handleStockSort('category')} className="px-3 sm:px-4 py-3 cursor-pointer hover:text-amber-400 transition whitespace-nowrap">
                      <div className="flex items-center gap-1">
                        <span>หมวดหมู่</span>
                        {stockSortField === 'category' ? (stockSortDirection === 'asc' ? <ArrowUp size={13} /> : <ArrowDown size={13} />) : <ArrowUpDown size={13} className="opacity-40" />}
                      </div>
                    </th>
                    <th onClick={() => handleStockSort('currentQty')} className="px-3 sm:px-4 py-3 text-right cursor-pointer hover:text-amber-400 transition whitespace-nowrap">
                      <div className="flex items-center justify-end gap-1">
                        <span>คงเหลือ</span>
                        {stockSortField === 'currentQty' ? (stockSortDirection === 'asc' ? <ArrowUp size={13} /> : <ArrowDown size={13} />) : <ArrowUpDown size={13} className="opacity-40" />}
                      </div>
                    </th>
                    <th onClick={() => handleStockSort('minimumQty')} className="px-3 sm:px-4 py-3 text-center cursor-pointer hover:text-amber-400 transition whitespace-nowrap">
                      <div className="flex items-center justify-center gap-1">
                        <span>ขั้นต่ำ</span>
                        {stockSortField === 'minimumQty' ? (stockSortDirection === 'asc' ? <ArrowUp size={13} /> : <ArrowDown size={13} />) : <ArrowUpDown size={13} className="opacity-40" />}
                      </div>
                    </th>
                    <th onClick={() => handleStockSort('status')} className="px-3 sm:px-4 py-3 text-center cursor-pointer hover:text-amber-400 transition whitespace-nowrap">
                      <div className="flex items-center justify-center gap-1">
                        <span>สถานะ</span>
                        {stockSortField === 'status' ? (stockSortDirection === 'asc' ? <ArrowUp size={13} /> : <ArrowDown size={13} />) : <ArrowUpDown size={13} className="opacity-40" />}
                      </div>
                    </th>
                    <th className="px-3 sm:px-4 py-3 text-center whitespace-nowrap">ปรับยอดสต็อก</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 text-xs sm:text-sm">
                  {loadingStocks ? (
                    <tr>
                      <td colSpan={6} className="text-center py-12 text-slate-500">
                        <div className="flex items-center justify-center gap-2">
                          <Loader2 size={20} className="animate-spin text-amber-500" />
                          <span>กำลังโหลดข้อมูลสต็อก...</span>
                        </div>
                      </td>
                    </tr>
                  ) : sortedStocks.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="text-center py-12 text-slate-500">
                        ไม่พบรายการสต็อกตามเงื่อนไขที่เลือก
                      </td>
                    </tr>
                  ) : (
                    sortedStocks.map((prod) => {
                      const cat = categories.find(c => c.id === prod.categoryId)
                      const st = stocks.find(s => s.productId === prod.id)
                      const currentQty = st ? st.currentQty : 0
                      const minQty = st ? st.minimumQty : 5
                      const isOut = currentQty === 0
                      const isLow = currentQty > 0 && currentQty <= minQty

                      return (
                        <tr key={prod.id} className="hover:bg-slate-800/40 transition">
                          <td className="px-3 sm:px-4 py-3 font-semibold text-slate-100 whitespace-nowrap">{prod.name}</td>
                          <td className="px-3 sm:px-4 py-3 whitespace-nowrap">
                            <span className="px-2.5 py-1 bg-slate-800 border border-slate-700 text-xs rounded-lg text-slate-300 inline-block">
                              {cat ? `${cat.icon} ${cat.name}` : 'ไม่ระบุ'}
                            </span>
                          </td>
                          <td className="px-3 sm:px-4 py-3 text-right font-mono font-bold text-sm sm:text-base whitespace-nowrap">
                            <span className={isOut ? 'text-red-400' : isLow ? 'text-amber-400' : 'text-emerald-400'}>
                              {currentQty.toLocaleString()}
                            </span>
                          </td>
                          <td className="px-3 sm:px-4 py-3 text-center whitespace-nowrap">
                            <input
                              type="number"
                              min={0}
                              value={minQty}
                              onChange={(e) => handleUpdateMinimumQty(prod.id, Math.max(0, Number(e.target.value)))}
                              className="w-16 sm:w-20 bg-slate-950 border border-slate-700 rounded-lg px-2 py-1 text-center font-mono text-xs text-slate-200 focus:outline-none focus:border-amber-500"
                            />
                          </td>
                          <td className="px-3 sm:px-4 py-3 text-center whitespace-nowrap">
                            {isOut ? (
                              <span className="px-2.5 py-1 bg-red-500/15 text-red-400 border border-red-500/30 text-xs rounded-full font-bold inline-block">
                                หมดสต็อก
                              </span>
                            ) : isLow ? (
                              <span className="px-2.5 py-1 bg-amber-500/15 text-amber-300 border border-amber-500/30 text-xs rounded-full font-bold inline-block">
                                ใกล้หมด
                              </span>
                            ) : (
                              <span className="px-2.5 py-1 bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 text-xs rounded-full font-bold inline-block">
                                ปกติ
                              </span>
                            )}
                          </td>
                          <td className="px-3 sm:px-4 py-3 text-center whitespace-nowrap">
                            <div className="inline-flex items-center justify-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleOpenStockModal(prod, 'in')}
                                className="px-2.5 py-1.5 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 rounded-lg text-xs font-bold inline-flex items-center gap-1 transition cursor-pointer whitespace-nowrap shrink-0"
                              >
                                <PackagePlus size={14} className="shrink-0" />
                                <span>รับเข้า</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleOpenStockModal(prod, 'adjust')}
                                className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-amber-300 border border-slate-700 rounded-lg text-xs font-bold inline-flex items-center gap-1 transition cursor-pointer whitespace-nowrap shrink-0"
                              >
                                <SlidersHorizontal size={14} className="shrink-0" />
                                <span>ปรับยอด</span>
                              </button>
                            </div>
                          </td>
                        </tr>
                      )
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* --- MODAL: ADD / EDIT PRODUCT --- */}
        {openProductModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm overflow-y-auto">
            <form onSubmit={handleSaveProduct} className="bg-slate-900 border border-slate-700 rounded-2xl p-5 sm:p-6 max-w-md w-full space-y-4 shadow-2xl my-auto">
              <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                <h3 className="text-base sm:text-lg font-bold text-amber-400 flex items-center gap-2">
                  <Package size={20} className="shrink-0" />
                  <span>{editingProduct ? 'แก้ไขสินค้า' : 'เพิ่มสินค้าใหม่'}</span>
                </h3>
                <button type="button" onClick={() => setOpenProductModal(false)} className="text-slate-400 hover:text-white cursor-pointer p-1">
                  <X size={20} />
                </button>
              </div>

              <div className="space-y-3 text-xs sm:text-sm">
                <div>
                  <label className="block text-slate-300 font-semibold mb-1">ชื่อสินค้า</label>
                  <input
                    type="text"
                    required
                    value={prodName}
                    onChange={(e) => setProdName(e.target.value)}
                    placeholder="เช่น Chang small, Soda"
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-white focus:outline-none focus:border-amber-500"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 font-semibold mb-1">หมวดหมู่</label>
                  <select
                    value={prodCategoryId}
                    onChange={(e) => setProdCategoryId(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-white focus:outline-none focus:border-amber-500"
                  >
                    {categories.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.icon} {cat.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-slate-300 font-semibold mb-1">ราคาปกติ (บาท)</label>
                    <input
                      type="number"
                      required
                      min={0}
                      step="any"
                      value={prodNormalPrice}
                      onChange={(e) => setProdNormalPrice(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-white font-mono focus:outline-none focus:border-amber-500"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-300 font-semibold mb-1">ราคา Tournament</label>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={prodTournamentPrice}
                      onChange={(e) => setProdTournamentPrice(e.target.value)}
                      placeholder="เว้นว่าง=เท่ากับปกติ"
                      className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-white font-mono focus:outline-none focus:border-amber-500"
                    />
                  </div>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setOpenProductModal(false)} className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs sm:text-sm font-bold cursor-pointer">
                  ยกเลิก
                </button>
                <button type="submit" className="px-4 py-2 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded-xl text-xs sm:text-sm font-bold cursor-pointer">
                  บันทึกสินค้า
                </button>
              </div>
            </form>
          </div>
        )}

        {/* --- MODAL: ADD / EDIT CATEGORY --- */}
        {openCatModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm overflow-y-auto">
            <form onSubmit={handleSaveCat} className="bg-slate-900 border border-slate-700 rounded-2xl p-5 sm:p-6 max-w-md w-full space-y-4 shadow-2xl my-auto">
              <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                <h3 className="text-base sm:text-lg font-bold text-amber-400">
                  {editingCat ? 'แก้ไขหมวดหมู่' : 'เพิ่มหมวดหมู่ใหม่'}
                </h3>
                <button type="button" onClick={() => setOpenCatModal(false)} className="text-slate-400 hover:text-white cursor-pointer p-1">
                  <X size={20} />
                </button>
              </div>

              <div className="space-y-3 text-xs sm:text-sm">
                <div>
                  <label className="block text-slate-300 font-semibold mb-1">ชื่อหมวดหมู่</label>
                  <input
                    type="text"
                    required
                    value={catName}
                    onChange={(e) => setCatName(e.target.value)}
                    placeholder="เช่น Beer, Mixer, Whiskey"
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-white focus:outline-none focus:border-amber-500"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 font-semibold mb-1.5">เลือกไอคอน</label>
                  <div className="grid grid-cols-7 gap-1.5">
                    {PRESET_EMOJIS.map((emoji) => (
                      <button
                        key={emoji}
                        type="button"
                        onClick={() => setCatIcon(emoji)}
                        className={`h-9 rounded-lg text-lg flex items-center justify-center border cursor-pointer ${catIcon === emoji ? 'bg-amber-500/20 border-amber-400' : 'bg-slate-950 border-slate-800 hover:border-slate-600'}`}
                      >
                        {emoji}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setOpenCatModal(false)} className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs sm:text-sm font-bold cursor-pointer">
                  ยกเลิก
                </button>
                <button type="submit" className="px-4 py-2 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded-xl text-xs sm:text-sm font-bold cursor-pointer">
                  บันทึกหมวดหมู่
                </button>
              </div>
            </form>
          </div>
        )}

        {/* --- MODAL: STOCK IN / ADJUST --- */}
        {stockModal.isOpen && stockModal.product && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm overflow-y-auto">
            <form onSubmit={handleSaveStock} className="bg-slate-900 border border-slate-700 rounded-2xl p-5 sm:p-6 max-w-md w-full space-y-4 shadow-2xl my-auto">
              <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                <h3 className="text-base sm:text-lg font-bold text-amber-400">
                  {stockModal.mode === 'in' ? 'รับสินค้าเข้าสต็อก' : 'ปรับปรุงยอดสต็อกคงเหลือ'}
                </h3>
                <button type="button" onClick={() => setStockModal({ isOpen: false, mode: null, product: null })} className="text-slate-400 hover:text-white cursor-pointer p-1">
                  <X size={20} />
                </button>
              </div>

              <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 text-xs space-y-1">
                <p className="text-slate-400">สินค้า: <strong className="text-white text-sm">{stockModal.product.name}</strong></p>
                <p className="text-slate-400">
                  ยอดปัจจุบัน:{' '}
                  <strong className="text-amber-400 font-mono">
                    {(stocks.find(s => s.productId === stockModal.product.id)?.currentQty ?? 0).toLocaleString()}
                  </strong>
                </p>
              </div>

              <div className="space-y-3 text-xs sm:text-sm">
                <div>
                  <label className="block text-slate-300 font-semibold mb-1">
                    {stockModal.mode === 'in' ? 'จำนวนที่รับเข้า (+)' : 'ยอดคงเหลือใหม่หลังปรับปรุง'}
                  </label>
                  <input
                    type="number"
                    required
                    min={stockModal.mode === 'in' ? 1 : 0}
                    value={stockInputQty}
                    onChange={(e) => setStockInputQty(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-white font-mono focus:outline-none focus:border-amber-500"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 font-semibold mb-1">หมายเหตุการเคลื่อนไหว</label>
                  <input
                    type="text"
                    value={stockNote}
                    onChange={(e) => setStockNote(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-white focus:outline-none focus:border-amber-500"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setStockModal({ isOpen: false, mode: null, product: null })} className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs sm:text-sm font-bold cursor-pointer">
                  ยกเลิก
                </button>
                <button type="submit" className="px-4 py-2 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded-xl text-xs sm:text-sm font-bold cursor-pointer">
                  ยืนยันบันทึก
                </button>
              </div>
            </form>
          </div>
        )}

        {/* --- MODAL: DELETE CONFIRM --- */}
        {deleteModal.isOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
            <div className="bg-slate-900 border border-red-500/30 rounded-2xl p-5 sm:p-6 max-w-sm w-full space-y-4 shadow-2xl">
              <h3 className="text-base sm:text-lg font-bold text-red-400">ยืนยันการลบข้อมูล</h3>
              <p className="text-xs sm:text-sm text-slate-300">
                ต้องการลบ <strong className="text-white">{deleteModal.name}</strong> ใช่หรือไม่? การกระทำนี้ไม่สามารถย้อนกลับได้
              </p>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setDeleteModal({ isOpen: false, type: null, id: null, name: '' })} className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-bold cursor-pointer">
                  ยกเลิก
                </button>
                <button type="button" onClick={confirmDelete} className="px-4 py-2 bg-red-600 hover:bg-red-500 text-white rounded-xl text-xs font-bold cursor-pointer">
                  ยืนยันลบ
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}