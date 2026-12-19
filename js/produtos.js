const WHATSAPP_PHONE = '5547989149089';
const PIX_KEY = '47989149089';
const PIX_MERCHANT_NAME = 'NEROS STUDIO';
const PIX_MERCHANT_CITY = 'JOINVILLE';

const BrandFilter = {
    select(brand, buttonEl) {
        document.querySelectorAll('.brand-tab-btn').forEach((btn) => {
            btn.classList.remove('active');
        });
        if (buttonEl) {
            buttonEl.classList.add('active');
        }

        document.querySelectorAll('.brand-section').forEach((section) => {
            const sectionBrand = section.getAttribute('data-brand');
            section.style.display = brand === 'all' || sectionBrand === brand ? '' : 'none';
        });
    }
};

const DeliveryRules = {
    isOnlyEbook(items) {
        if (!Array.isArray(items) || items.length === 0) return false;
        return items.every((item) => {
            const name = String(item.name || '').toLowerCase();
            return name.includes('e-book');
        });
    },

    syncOption(items) {
        const select = document.getElementById('deliveryType');
        if (!select) return;

        const digitalOption = select.querySelector('option[value="digital"]');
        if (!digitalOption) return;

        const onlyEbook = this.isOnlyEbook(items);

        digitalOption.hidden = !onlyEbook;
        digitalOption.disabled = !onlyEbook;

        if (onlyEbook) {
            select.value = 'digital';
        } else if (select.value === 'digital') {
            select.value = 'retirada';
        }

        ShopCheckout.toggleDeliveryFields();
    }
};

const ShopCart = {
    items: [],

    add(name, price) {
        const numericPrice = Number(price) || 0;
        const existing = this.items.find((item) => item.name === name);

        if (existing) {
            existing.qty += 1;
        } else {
            this.items.push({ name, price: numericPrice, qty: 1 });
        }

        this.render();
    },

    addWithVariant(baseName, selectId, price) {
        const selectEl = document.getElementById(selectId);
        const variant = selectEl ? selectEl.value : '';
        const fullName = variant ? `${baseName} (${variant})` : baseName;
        this.add(fullName, price);
    },

    remove(index) {
        this.items.splice(index, 1);
        this.render();
    },

    getTotal() {
        return this.items.reduce((sum, item) => sum + item.price * item.qty, 0);
    },

    formatBRL(value) {
        return value.toLocaleString('pt-BR', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2
        });
    },

    render() {
        const listEl = document.getElementById('cartList');
        const totalEl = document.getElementById('cartTotal');

        if (!listEl || !totalEl) return;

        if (this.items.length === 0) {
            listEl.innerHTML = '<p style="font-size:0.86rem;color:#555555;">Nenhum item adicionado ainda.</p>';
        } else {
            listEl.innerHTML = this.items
                .map(
                    (item, idx) => `
                <div class="cart-row">
                    <div class="cart-row-details">
                        <strong>${item.name}</strong>
                        <small>${item.qty}x R$ ${this.formatBRL(item.price)}</small>
                    </div>
                    <div style="display:flex;align-items:center;gap:6px;">
                        <span class="cart-row-price">R$ ${this.formatBRL(item.price * item.qty)}</span>
                        <button type="button" class="btn-remove-item" onclick="ShopCart.remove(${idx})" aria-label="Remover item">
                            <i class="fa-solid fa-trash"></i>
                        </button>
                    </div>
                </div>
            `
                )
                .join('');
        }

        const total = this.getTotal();
        totalEl.textContent = `Total: R$ ${this.formatBRL(total)}`;
        DeliveryRules.syncOption(this.items);
        PixCheckout.update(total);
    }
};

const PixCheckout = {
    crc16(payload) {
        let crc = 0xffff;
        for (let i = 0; i < payload.length; i += 1) {
            crc ^= payload.charCodeAt(i) << 8;
            for (let j = 0; j < 8; j += 1) {
                crc = (crc & 0x8000) !== 0 ? (crc << 1) ^ 0x1021 : crc << 1;
                crc &= 0xffff;
            }
        }
        return crc.toString(16).toUpperCase().padStart(4, '0');
    },

    tlv(id, value) {
        const clean = String(value ?? '');
        return `${id}${String(clean.length).padStart(2, '0')}${clean}`;
    },

    normalizeKey(rawKey) {
        const trimmed = String(rawKey || '').trim();
        const digits = trimmed.replace(/\D/g, '');
        if (!trimmed.includes('@') && (digits.length === 10 || digits.length === 11)) {
            return `+55${digits}`;
        }
        return trimmed;
    },

    sanitizeText(str, maxLen) {
        return String(str || '')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/[^A-Za-z0-9 .,-]/g, '')
            .trim()
            .toUpperCase()
            .slice(0, maxLen);
    },

    buildPayload(amount) {
        const key = this.normalizeKey(PIX_KEY);
        const merchantName = this.sanitizeText(PIX_MERCHANT_NAME, 25) || 'NEROS STUDIO';
        const merchantCity = this.sanitizeText(PIX_MERCHANT_CITY, 15) || 'JOINVILLE';

        const gui = this.tlv('00', 'br.gov.bcb.pix');
        const keyField = this.tlv('01', key);
        const merchantAccount = this.tlv('26', `${gui}${keyField}`);

        const amountField =
            Number.isFinite(amount) && amount > 0 ? this.tlv('54', amount.toFixed(2)) : '';

        const txidField = this.tlv('05', 'NEROS');
        const additionalData = this.tlv('62', txidField);

        const withoutCrc =
            this.tlv('00', '01') +
            merchantAccount +
            this.tlv('52', '0000') +
            this.tlv('53', '986') +
            amountField +
            this.tlv('58', 'BR') +
            this.tlv('59', merchantName) +
            this.tlv('60', merchantCity) +
            additionalData +
            '6304';

        return `${withoutCrc}${this.crc16(withoutCrc)}`;
    },

    renderQr(payload) {
        const canvas = document.getElementById('pixQrCanvas');
        if (!canvas) return;

        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        if (typeof qrcode === 'undefined') {
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.fillStyle = '#111111';
            ctx.font = 'bold 12px sans-serif';
            ctx.fillText('QR indisponível (sem lib)', 14, canvas.height / 2);
            return;
        }

        try {
            const qr = qrcode(0, 'M');
            qr.addData(payload);
            qr.make();

            const count = qr.getModuleCount();
            const margin = 10;
            const cell = (canvas.width - margin * 2) / count;

            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);

            ctx.fillStyle = '#111111';
            for (let r = 0; r < count; r += 1) {
                for (let c = 0; c < count; c += 1) {
                    if (qr.isDark(r, c)) {
                        ctx.fillRect(
                            Math.round(margin + c * cell),
                            Math.round(margin + r * cell),
                            Math.ceil(cell),
                            Math.ceil(cell)
                        );
                    }
                }
            }
        } catch (err) {
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.fillStyle = '#b91c1c';
            ctx.font = 'bold 12px sans-serif';
            ctx.fillText('Erro ao gerar QR Code', 24, canvas.height / 2);
        }
    },

    update(total) {
        const amountLabel = document.getElementById('pixQrAmount');
        const codeEl = document.getElementById('pixCopiaCola');

        if (amountLabel) {
            amountLabel.textContent = `Valor no QR Code: R$ ${ShopCart.formatBRL(total)}`;
        }
        if (!codeEl) return;

        if (!total || total <= 0) {
            codeEl.textContent = 'Adicione itens para gerar o código';
            const canvas = document.getElementById('pixQrCanvas');
            canvas?.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
            return;
        }

        const payload = this.buildPayload(total);
        codeEl.textContent = payload;
        requestAnimationFrame(() => this.renderQr(payload));
    },

    copyKey() {
        const key = this.normalizeKey(PIX_KEY);
        navigator.clipboard?.writeText(key);
    },

    copyCode() {
        const codeEl = document.getElementById('pixCopiaCola');
        if (!codeEl || codeEl.textContent.startsWith('Adicione')) return;
        navigator.clipboard?.writeText(codeEl.textContent.trim());
    }
};

const ShopCheckout = {
    lastMessage: '',

    togglePaymentFields() {
        const method = document.getElementById('paymentMethod')?.value;
        const pixBox = document.getElementById('pixContainer');
        const cardBox = document.getElementById('cardContainer');

        if (pixBox) pixBox.style.display = method === 'pix' ? 'block' : 'none';
        if (cardBox) cardBox.style.display = method === 'card' ? 'block' : 'none';

        if (method === 'pix') {
            PixCheckout.update(ShopCart.getTotal());
        }
    },

    toggleDeliveryFields() {
        const delivery = document.getElementById('deliveryType')?.value;
        const addressBox = document.getElementById('addressContainer');
        if (addressBox) {
            addressBox.style.display = delivery === 'entrega' ? 'block' : 'none';
        }
    },

    confirmOrder() {
        const name = document.getElementById('customerName')?.value.trim() || '';
        const delivery = document.getElementById('deliveryType')?.value || '';
        const address = document.getElementById('customerAddress')?.value.trim() || '';
        const payment = document.getElementById('paymentMethod')?.value || '';
        const confirmBox = document.getElementById('orderConfirmation');
        const summaryList = document.getElementById('confirmedItemsList');

        if (ShopCart.items.length === 0) {
            alert('Adicione pelo menos um produto antes de confirmar.');
            return;
        }
        if (!name) {
            alert('Informe seu nome.');
            return;
        }
        if (delivery === 'entrega' && !address) {
            alert('Informe o endereço de entrega.');
            return;
        }

        const total = ShopCart.getTotal();
        const lines = ShopCart.items.map(
            (i) => `- ${i.qty}x ${i.name} (R$ ${ShopCart.formatBRL(i.price * i.qty)})`
        );

        this.lastMessage = [
            'Olá! Gostaria de confirmar meu pedido na Neros Studio Barbearia:',
            `Cliente: ${name}`,
            `Recebimento: ${delivery}`,
            delivery === 'entrega' ? `Endereço: ${address}` : null,
            `Pagamento: ${payment === 'pix' ? 'Pix' : 'Cartão (maquininha / link)'}`,
            'Itens:',
            ...lines,
            `Total: R$ ${ShopCart.formatBRL(total)}`
        ]
            .filter(Boolean)
            .join('\n');

        if (summaryList) {
            summaryList.innerHTML = ShopCart.items
                .map((i) => `<li>${i.qty}x ${i.name} — R$ ${ShopCart.formatBRL(i.price * i.qty)}</li>`)
                .join('');
        }
        if (confirmBox) {
            confirmBox.style.display = 'block';
        }
    },

    sendToWhatsApp(customText) {
        const text = customText || this.lastMessage;
        if (!text) return;
        window.open(
            `https://wa.me/${WHATSAPP_PHONE}?text=${encodeURIComponent(text)}`,
            '_blank',
            'noopener,noreferrer'
        );
    }
};

document.addEventListener('DOMContentLoaded', () => {
    ShopCart.render();
    ShopCheckout.togglePaymentFields();
    ShopCheckout.toggleDeliveryFields();
});