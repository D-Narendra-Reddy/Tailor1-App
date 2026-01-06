document.addEventListener('DOMContentLoaded', () => {
    // ==========================================
    // 1. STATE & CONFIG
    // ==========================================
    let orders = [];
    let garmentCount = 1;
    let currentTab = 'active'; // 'active' or 'history'
    let db = null;
    let auth = null;
    let currentUser = null;

    const defaultConfig = {
        apiKey: "AIzaSyDx__87eEPs0-LnR2Mpiwi1rwUW7bkrNpw",
        authDomain: "tailor-app-4c4aa.firebaseapp.com",
        projectId: "tailor-app-4c4aa",
        storageBucket: "tailor-app-4c4aa.firebasestorage.app",
        messagingSenderId: "576164020658",
        appId: "1:576164020658:web:1638406a9ead8e85dc64ab",
        measurementId: "G-FCYPVF4RRE"
    };

    // CLOUDINARY CONFIG (User to fill this)
    const cloudinaryConfig = {
        cloudName: 'dkivosfsj', // e.g. 'demo'
        uploadPreset: 'tailor_unsigned' // folder: tailor-orders
    };

    // DOM Elements
    const ordersGrid = document.getElementById('ordersGrid');
    const newOrderBtn = document.getElementById('newOrderBtn');
    const orderModal = document.getElementById('orderModal');
    const closeModalBtn = document.getElementById('closeModalBtn');
    const orderForm = document.getElementById('orderForm');
    const searchInput = document.getElementById('searchInput');
    const dateFilter = document.getElementById('dateFilter'); // New Date Filter
    const addItemBtn = document.getElementById('addItemBtn');
    const itemsContainer = document.getElementById('itemsContainer');
    const tabBtns = document.querySelectorAll('.tab-btn');
    const loginBtn = document.getElementById('loginBtn');
    const logoutBtn = document.getElementById('logoutBtn');
    const localBackupControls = document.getElementById('localBackupControls');
    const fabBtn = document.getElementById('fabBtn');

    // 2. INITIALIZATION
    // ==========================================
    // Notification logic removed by user request

    const savedConfig = localStorage.getItem('firebaseConfig');
    if (savedConfig) {
        initializeFirebase(JSON.parse(savedConfig));
    } else {
        initializeFirebase(defaultConfig);
    }

    // ==========================================
    // 3. EVENT LISTENERS
    // ==========================================
    if (newOrderBtn) newOrderBtn.addEventListener('click', openModal);
    if (fabBtn) fabBtn.addEventListener('click', openModal);

    closeModalBtn.addEventListener('click', closeModal);
    orderForm.addEventListener('submit', handleAddOrder);

    searchInput.addEventListener('input', (e) => renderOrders(e.target.value.toLowerCase()));

    if (dateFilter) {
        dateFilter.addEventListener('change', () => {
            renderOrders(searchInput.value.toLowerCase());
        });
    }

    addItemBtn.addEventListener('click', addGarmentRow);

    tabBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            tabBtns.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            currentTab = btn.dataset.tab;
            renderOrders(searchInput.value.toLowerCase());
        });
    });

    itemsContainer.addEventListener('click', (e) => {
        if (e.target.classList.contains('remove-item-btn')) {
            e.target.closest('.garment-item').remove();
            updateItemLabels();
        }
    });

    // Auth Listeners
    loginBtn.addEventListener('click', () => {
        if (!auth) return;
        const provider = new firebase.auth.GoogleAuthProvider();
        provider.setCustomParameters({ prompt: 'select_account' });
        auth.signInWithPopup(provider).catch(err => {
            console.error(err);
            alert("Login Failed: " + err.message);
        });
    });

    logoutBtn.addEventListener('click', () => {
        if (auth) {
            auth.signOut().then(() => window.location.reload());
        }
    });

    // ==========================================
    // 4. CORE FUNCTIONS
    // ==========================================

    function initializeFirebase(config) {
        if (!firebase.apps.length) {
            firebase.initializeApp(config);
        }
        db = firebase.firestore();
        auth = firebase.auth();

        db.enablePersistence().catch(err => console.log("Persistence error:", err.code));

        auth.onAuthStateChanged(async user => {
            currentUser = user;
            if (user) {
                // Logged In
                loginBtn.classList.add('hidden');
                logoutBtn.classList.remove('hidden');
                logoutBtn.innerHTML = `Sign Out <span class="user-email">(${user.email})</span>`;
                if (localBackupControls) localBackupControls.classList.add('hidden');

                ordersGrid.innerHTML = '<div style="grid-column:1/-1; text-align:center; padding:2rem;">⏳ Finding your orders...</div>';

                // Auto-Migration
                checkAndMigrateLocalData(user);

                subscribeToOrders();
            } else {
                // Logged Out
                loginBtn.classList.remove('hidden');
                logoutBtn.classList.add('hidden');
                if (localBackupControls) localBackupControls.classList.remove('hidden');

                loadOrdersLocal();
                renderOrders();
            }
        });
    }

    async function checkAndMigrateLocalData(user) {
        const localData = localStorage.getItem('tailoringOrders');
        if (localData) {
            const localOrders = JSON.parse(localData);
            if (localOrders.length > 0) {
                const doUpload = confirm(`Found ${localOrders.length} offline orders. Upload them to your account?`);
                if (doUpload) {
                    try {
                        let count = 0;
                        for (const order of localOrders) {
                            const newOrder = { ...order, userId: user.uid };
                            delete newOrder.id;
                            await db.collection('tailoring_orders').add(newOrder);
                            count++;
                        }
                        alert(`Uploaded ${count} orders. Clearing local storage.`);
                        localStorage.removeItem('tailoringOrders');
                    } catch (e) {
                        alert("Error uploading: " + e.message);
                    }
                }
            }
        }
    }

    let unsubscribe = null;
    function subscribeToOrders() {
        if (unsubscribe) unsubscribe();
        const ordersRef = db.collection('tailoring_orders').where('userId', '==', currentUser.uid);
        unsubscribe = ordersRef.onSnapshot(snapshot => {
            orders = [];
            snapshot.forEach(doc => orders.push({ id: doc.id, ...doc.data() }));
            orders.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
            renderOrders(searchInput.value.toLowerCase());
        }, error => {
            console.error("Sync Error:", error);
        });
    }

    function loadOrdersLocal() {
        const storedOrders = localStorage.getItem('tailoringOrders');
        if (storedOrders) orders = JSON.parse(storedOrders);
    }

    // ==========================================
    // 5. UI & RENDER LOGIC
    // ==========================================

    function renderOrders(filterStart = '') {
        ordersGrid.innerHTML = '';
        const statusFilter = currentTab === 'active' ? 'Pending' : 'Completed';
        const dateValue = dateFilter ? dateFilter.value : '';

        const filteredOrders = orders.filter(order => {
            const matchesSearch = order.customerName.toLowerCase().includes(filterStart) ||
                order.phoneNumber.includes(filterStart);
            const matchesStatus = (order.status || 'Pending') === statusFilter;

            let matchesDate = true;
            if (dateValue) {
                matchesDate = order.deliveryDate === dateValue;
            }

            return matchesSearch && matchesStatus && matchesDate;
        });

        if (filteredOrders.length === 0) {
            ordersGrid.innerHTML = `
                <div class="empty-state" style="grid-column: 1/-1; text-align: center; padding: 2rem; color: #666;">
                    <p>${currentUser ? 'Synced with Cloud.' : 'Local Mode.'}</p>
                    <p>${filterStart || dateValue ? 'No matching orders found.' : (currentTab === 'active' ? 'No active orders.' : 'No history.')}</p>
                </div>
            `;
            return;
        }

        filteredOrders.forEach((order, index) => {
            const card = document.createElement('div');
            card.className = `order-card ${order.status === 'Completed' ? 'completed' : ''}`;
            card.style.animationDelay = `${index * 0.1}s`;

            const dateOptions = { day: '2-digit', month: 'short', year: 'numeric' };
            const deliveryDate = new Date(order.deliveryDate).toLocaleDateString('en-GB', dateOptions).replace(/ /g, ' ');
            const orderedDate = new Date(order.createdAt).toLocaleDateString('en-GB', dateOptions).replace(/ /g, ' ');

            // Items Display
            let itemsHtml = '';
            if (order.items && order.items.length > 0) {
                order.items.forEach((item, idx) => {
                    itemsHtml += `
                        <div class="order-item-display">
                            <div class="item-display-header">
                                <span>Item ${idx + 1}</span>
                                <span style="font-weight:normal; font-size:0.8rem; color:#666;">${item.note || ''}</span>
                            </div>
                            <div class="card-images" style="margin-top:0.2rem; border-top:none; padding-top:0;">
                                ${renderSingleImagePair(item.images)}
                            </div>
                        </div>
                    `;
                });
            } else if (order.quantity) {
                itemsHtml = `<div style="font-size:0.85rem; color:#888; font-style:italic; padding-top:0.5rem;">Legacy Order (Qty: ${order.quantity})</div>`;
            }

            const actionBtn = order.status === 'Pending'
                ? `<button class="btn-icon complete-btn" title="Mark Completed">✅</button>`
                : `<button class="btn-icon reactivate-btn" title="Re-activate">↩️</button>`;

            card.innerHTML = `
                <div class="card-header">
                    <h3>${order.customerName}</h3>
                    <div class="status-badge-group">
                        <span class="status-badge">${order.dressType}</span>
                        ${order.quantity > 1 ? `<span class="status-badge qty-badge">Qty: ${order.quantity}</span>` : ''}
                    </div>
                </div>
                <div class="card-details">
                    <p><strong>Phone:</strong> ${order.phoneNumber}</p>
                    <div style="margin-top:0.5rem; padding-top:0.5rem; border-top:1px dashed #eee;">
                        <p style="font-size:0.85rem; color:#666;">Ordered: <span style="color:#333;">${orderedDate}</span></p>
                        <p style="font-size:0.95rem; color:#800020; font-weight:600;">Delivery: ${deliveryDate}</p>
                    </div>
                </div>
                <div class="measurements-preview">
                    ${renderMeasurements(order.measurements)}
                </div>
                ${itemsHtml}
                ${order.notes ? `<div class="card-details" style="font-size: 0.85rem; font-style: italic; color: #888; margin-top:0.5rem;">Global Notes: "${order.notes}"</div>` : ''}
                <div class="card-actions">
                    ${actionBtn}
                    <button class="btn-icon edit-btn" title="Edit">✏️</button>
                    <button class="btn-icon delete-btn" title="Delete">🗑️</button>
                    <a href="tel:${order.phoneNumber}" class="btn-icon" title="Call">📞</a>
                </div>
            `;

            // Attach Listeners via References (Better closure handling)
            const deleteBtn = card.querySelector('.delete-btn');
            deleteBtn.onclick = () => handleDeleteOrder(order.id);

            const editBtn = card.querySelector('.edit-btn');
            editBtn.onclick = () => handleEditOrder(order.id);

            const statusBtn = card.querySelector('.complete-btn, .reactivate-btn');
            if (statusBtn) statusBtn.onclick = (e) => { e.stopPropagation(); toggleOrderCompletion(order.id); };

            // Card Click to Open Details
            card.onclick = (e) => {
                // Prevent opening if clicking specific action buttons or links
                if (e.target.closest('button') || e.target.closest('a')) return;
                openDetailsModal(order);
            };

            ordersGrid.appendChild(card);
        });
    }

    // DETAILS MODAL LOGIC
    const detailsModal = document.getElementById('detailsModal');
    const closeDetailsBtn = document.getElementById('closeDetailsBtn');
    if (closeDetailsBtn) closeDetailsBtn.onclick = () => detailsModal.classList.add('hidden');

    function openDetailsModal(order) {
        const content = document.getElementById('detailsContent');
        const dateOptions = { day: '2-digit', month: 'short', year: 'numeric' };

        let itemsHtml = '';
        if (order.items && order.items.length > 0) {
            order.items.forEach((item, idx) => {
                itemsHtml += `
                    <div class="large-image-card">
                        <div style="font-weight:600; color:#555; margin-bottom:0.5rem;">Item ${idx + 1} ${item.note ? `(${item.note})` : ''}</div>
                        ${item.images && item.images.embroidery ? `
                            <div>
                                <div class="details-label">Embroidery Design</div>
                                <img src="${item.images.embroidery}" class="large-image">
                            </div>` : ''}
                        ${item.images && item.images.saree ? `
                            <div style="margin-top:1rem;">
                                <div class="details-label">Saree/Fabric</div>
                                <img src="${item.images.saree}" class="large-image">
                            </div>` : ''}
                    </div>
                `;
            });
        }

        const m = order.measurements || {};
        content.innerHTML = `
            <div class="details-section">
                <div style="font-size:1.5rem; font-weight:700; color:#800020; margin-bottom:0.5rem;">${order.customerName}</div>
                <div class="details-grid">
                    <div>
                        <div class="details-label">Phone</div>
                        <div class="details-value"><a href="tel:${order.phoneNumber}" style="text-decoration:none; color:inherit;">${order.phoneNumber}</a></div>
                    </div>
                    <div>
                        <div class="details-label">Delivery Date</div>
                        <div class="details-value">${new Date(order.deliveryDate).toLocaleDateString('en-GB', dateOptions).replace(/ /g, ' ')}</div>
                    </div>
                    <div>
                        <div class="details-label">Dress Type</div>
                        <div class="details-value">${order.dressType}</div>
                    </div>
                    <div>
                        <div class="details-label">Status</div>
                        <div class="details-value" style="color:${order.status === 'Completed' ? 'green' : '#800020'}">${order.status || 'Pending'}</div>
                    </div>
                </div>
            </div>
            
            <div class="details-section">
                <div style="font-weight:600; margin-bottom:0.8rem; color:#444;">Measurements</div>
                <div class="measurement-grid-read" style="display:grid; grid-template-columns: repeat(2, 1fr); gap:0.8rem; font-size:0.95rem;">
                    ${Object.entries(m).map(([key, val]) => val ? `<div><span style="color:#777;">${key.replace(/([A-Z])/g, ' $1').trim()}:</span> <strong>${val}"</strong></div>` : '').join('')}
                </div>
            </div>

            ${itemsHtml ? `<div class="large-image-container">${itemsHtml}</div>` : '<div style="color:#888; font-style:italic;">No images attached.</div>'}
            
            ${order.notes ? `<div style="margin-top:1.5rem; background:#fffcf0; padding:1rem; border-radius:8px; border:1px solid #eee;"><strong>Notes:</strong> ${order.notes}</div>` : ''}
        `;

        detailsModal.classList.remove('hidden');
    }

    function renderMeasurements(m) {
        if (!m) return '';
        let html = '';
        if (m.shoulder) html += `<span>Shldr: ${m.shoulder}"</span>`;
        if (m.chestAround) html += `<span>Chest: ${m.chestAround}"</span>`;
        if (m.waistAround) html += `<span>Waist: ${m.waistAround}"</span>`;
        if (m.blouseLength) html += `<span>Len: ${m.blouseLength}"</span>`;
        return html || '<span>No measurements added</span>';
    }

    function renderSingleImagePair(imgs) {
        if (!imgs) return '';
        let html = '<div style="display:flex; gap:0.5rem;">';
        if (imgs.embroidery) html += `<img src="${imgs.embroidery}" class="card-img-preview" style="width:50px; height:50px; object-fit:cover;">`;
        if (imgs.saree) html += `<img src="${imgs.saree}" class="card-img-preview" style="width:50px; height:50px; object-fit:cover;">`;
        html += '</div>';
        return html;
    }

    // ==========================================
    // 6. ACTION HANDLERS
    // ==========================================

    function openModal() {
        document.getElementById('orderId').value = '';
        document.querySelector('.modal-header h2').innerText = 'New Client Order';
        document.querySelector('button[type="submit"]').innerText = 'Save Order';

        itemsContainer.innerHTML = `
            <div class="garment-item">
                <div class="garment-header">
                    <span>Item 1</span>
                </div>
                <div class="form-row">
                    <div class="form-group"><label>Item Note</label><input type="text" name="itemNote[]"></div>
                </div>
                <div class="form-row">
                    <div class="form-group"><label>Embroidery</label><input type="file" name="embroideryImg[]" accept="image/*"></div>
                    <div class="form-group"><label>Saree</label><input type="file" name="sareeImg[]" accept="image/*"></div>
                </div>
            </div>`;
        garmentCount = 1;
        orderModal.classList.remove('hidden');
    }

    function closeModal() {
        orderModal.classList.add('hidden');
        orderForm.reset();
        document.getElementById('orderId').value = '';
    }

    window.handleEditOrder = function (id) {
        const order = orders.find(o => o.id === id);
        if (!order) return;

        document.getElementById('orderId').value = order.id;
        document.querySelector('.modal-header h2').innerText = 'Edit Order';
        document.querySelector('button[type="submit"]').innerText = 'Update Order';

        document.getElementById('customerName').value = order.customerName;
        document.getElementById('phoneNumber').value = order.phoneNumber;
        document.getElementById('deliveryDate').value = order.deliveryDate;
        document.getElementById('dressType').value = order.dressType;
        document.getElementById('notes').value = order.notes || '';

        // Measurements
        const m = order.measurements || {};
        document.querySelectorAll('.measurements-grid input').forEach(input => {
            if (m[input.name]) input.value = m[input.name];
        });

        // Items
        itemsContainer.innerHTML = '';
        const items = order.items || [];
        if (items.length === 0) {
            addGarmentRow();
        } else {
            items.forEach((item, index) => {
                const div = document.createElement('div');
                div.className = 'garment-item';
                div.innerHTML = `
                    <div class="garment-header">
                        <span>Item ${index + 1}</span>
                        ${index > 0 ? '<span class="remove-item-btn">Remove</span>' : ''}
                    </div>
                    <div class="form-row">
                        <div class="form-group">
                            <label>Item Note</label>
                            <input type="text" name="itemNote[]" value="${item.note || ''}">
                        </div>
                    </div>
                    <div class="form-row">
                        <div class="form-group">
                            <label>Embroidery ${item.images && item.images.embroidery ? '✅' : ''}</label>
                            <input type="file" name="embroideryImg[]" accept="image/*">
                        </div>
                        <div class="form-group">
                            <label>Saree ${item.images && item.images.saree ? '✅' : ''}</label>
                            <input type="file" name="sareeImg[]" accept="image/*">
                        </div>
                    </div>
                `;
                itemsContainer.appendChild(div);
            });
            garmentCount = items.length;
        }
        orderModal.classList.remove('hidden');
    };

    async function handleAddOrder(e) {
        e.preventDefault();
        const submitBtn = orderForm.querySelector('button[type="submit"]');
        submitBtn.disabled = true;
        submitBtn.innerText = "Saving...";

        try {
            const orderId = document.getElementById('orderId').value;
            const isEdit = !!orderId;
            let existingOrder = isEdit ? orders.find(o => o.id === orderId) : null;

            const formData = new FormData(orderForm);
            const itemElements = itemsContainer.querySelectorAll('.garment-item');
            const itemsData = [];

            for (let i = 0; i < itemElements.length; i++) {
                const itemEl = itemElements[i];
                const note = itemEl.querySelector('input[name="itemNote[]"]').value;
                const embInput = itemEl.querySelector('input[name="embroideryImg[]"]');
                const sarInput = itemEl.querySelector('input[name="sareeImg[]"]');

                let embroideryUrl = null;
                if (embInput.files[0]) {
                    embroideryUrl = await uploadToCloudinary(embInput.files[0]);
                } else if (isEdit && existingOrder && existingOrder.items && existingOrder.items[i]) {
                    embroideryUrl = existingOrder.items[i].images.embroidery;
                }

                let sareeUrl = null;
                if (sarInput.files[0]) {
                    sareeUrl = await uploadToCloudinary(sarInput.files[0]);
                } else if (isEdit && existingOrder && existingOrder.items && existingOrder.items[i]) {
                    sareeUrl = existingOrder.items[i].images.saree;
                }

                itemsData.push({
                    id: Date.now() + '_' + i,
                    note: note,
                    images: { embroidery: embroideryUrl, saree: sareeUrl }
                });
            }

            const newOrder = {
                userId: currentUser ? currentUser.uid : 'local',
                customerName: formData.get('customerName'),
                phoneNumber: formData.get('phoneNumber'),
                deliveryDate: formData.get('deliveryDate'),
                dressType: document.getElementById('dressType').value,
                quantity: itemsData.length,
                measurements: {
                    shoulder: formData.get('shoulder'),
                    shoulderFullLength: formData.get('shoulderFullLength'),
                    chestAround: formData.get('chestAround'),
                    waistAround: formData.get('waistAround'),
                    frontNeckDown: formData.get('frontNeckDown'),
                    backNeckDown: formData.get('backNeckDown'),
                    blouseLength: formData.get('blouseLength'),
                    sleeveLength: formData.get('sleeveLength'),
                    sleeveAround: formData.get('sleeveAround'),
                    armholeAround: formData.get('armholeAround')
                },
                items: itemsData,
                notes: document.getElementById('notes').value,
                status: existingOrder ? existingOrder.status : 'Pending',
                createdAt: existingOrder ? existingOrder.createdAt : new Date().toISOString()
            };

            // SIZE CHECK (Log only)
            const orderSize = new Blob([JSON.stringify(newOrder)]).size;
            console.log(`Order Size: ${(orderSize / 1024).toFixed(2)} KB`);

            closeModal();

            if (currentUser && db) {
                if (isEdit) {
                    const updateData = { ...newOrder };
                    delete updateData.id;
                    await db.collection('tailoring_orders').doc(orderId).update(updateData);
                } else {
                    await db.collection('tailoring_orders').add(newOrder);
                }
            } else {
                if (isEdit) {
                    newOrder.id = orderId;
                    const idx = orders.findIndex(o => o.id === orderId);
                    if (idx !== -1) orders[idx] = newOrder;
                } else {
                    newOrder.id = Date.now().toString();
                    orders.unshift(newOrder);
                }
                localStorage.setItem('tailoringOrders', JSON.stringify(orders));
                renderOrders(searchInput.value.toLowerCase());
            }

        } catch (err) {
            console.error(err);
            alert("Error: " + err.message);
        } finally {
            submitBtn.disabled = false;
            submitBtn.innerText = isEdit ? "Update Order" : "Save Order";
        }
    }

    async function toggleOrderCompletion(id) {
        const order = orders.find(o => o.id === id);
        if (!order) return;

        const newStatus = order.status === 'Pending' ? 'Completed' : 'Pending';
        if (confirm(newStatus === 'Completed' ? 'Mark Completed?' : 'Re-activate?')) {
            if (currentUser && db) {
                await db.collection('tailoring_orders').doc(id).update({ status: newStatus });
            } else {
                order.status = newStatus;
                localStorage.setItem('tailoringOrders', JSON.stringify(orders));
                renderOrders(searchInput.value.toLowerCase());
            }
        }
    }

    async function handleDeleteOrder(id) {
        if (confirm('Delete permanently?')) {
            if (currentUser && db) {
                await db.collection('tailoring_orders').doc(id).delete();
            } else {
                orders = orders.filter(o => o.id !== id);
                localStorage.setItem('tailoringOrders', JSON.stringify(orders));
                renderOrders(searchInput.value.toLowerCase());
            }
        }
    }

    function addGarmentRow() {
        garmentCount++;
        const div = document.createElement('div');
        div.className = 'garment-item';
        div.innerHTML = `
            <div class="garment-header">
                <span>Item ${garmentCount}</span>
                <span class="remove-item-btn">Remove</span>
            </div>
            <div class="form-row">
                <div class="form-group"><label>Item Note</label><input type="text" name="itemNote[]"></div>
            </div>
            <div class="form-row">
                <div class="form-group"><label>Embroidery</label><input type="file" name="embroideryImg[]" accept="image/*"></div>
                <div class="form-group"><label>Saree</label><input type="file" name="sareeImg[]" accept="image/*"></div>
            </div>
        `;
        itemsContainer.appendChild(div);

        const items = itemsContainer.querySelectorAll('.garment-item');
        items.forEach((item, index) => {
            const span = item.querySelector('.garment-header span');
            if (span) span.textContent = `Item ${index + 1}`;
        });
    }

    function updateItemLabels() {
        const items = itemsContainer.querySelectorAll('.garment-item');
        garmentCount = items.length;
        items.forEach((item, index) => {
            const span = item.querySelector('.garment-header span');
            if (span) span.textContent = `Item ${index + 1}`;
        });
    }

    // Cloudinary Upload Function
    async function uploadToCloudinary(file) {
        if (!file) return null;

        // Validation for placeholders
        if (cloudinaryConfig.cloudName === 'YOUR_CLOUD_NAME' || cloudinaryConfig.uploadPreset === 'YOUR_UPLOAD_PRESET') {
            throw new Error("Please configure Cloudinary in script.js (cloudName & uploadPreset)");
        }

        const formData = new FormData();
        formData.append('file', file);
        formData.append('upload_preset', cloudinaryConfig.uploadPreset);

        try {
            const response = await fetch(`https://api.cloudinary.com/v1_1/${cloudinaryConfig.cloudName}/image/upload`, {
                method: 'POST',
                body: formData
            });

            if (!response.ok) throw new Error('Upload Failed');

            const data = await response.json();
            return data.secure_url; // Returns the URL
        } catch (error) {
            console.error("Cloudinary Error:", error);
            throw new Error("Image Upload Failed. Check internet or config.");
        }
    }
});
