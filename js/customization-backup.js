// =========================================================
// CUSTOMIZATION SHEET (FULL PARITY)
// =========================================================
function openCustomizationSheet(initialTab) {
  if (['APPEARANCE','TABS','AI_DATA'].includes(initialTab)) customSheetTab = initialTab;
  const root = document.getElementById('modal-root');
  let sheetOpen = true;
  window.__customSheetOpen = true;
  let sheetMounted = false;
  let themePreviewSnapshot = null;
  /* v258: borrador de la clave API. Un repintado externo (snapshot de
     apariencia/nube) no debe reponer el valor guardado ni cerrar el
     teclado mientras Julian corrige/borra un carácter. */
  let geminiKeyDraft = null;
  let geminiKeyFocusState = null;
  /* v262: resultado de «Probar clave», sobrevive a repintados. */
  let geminiKeyTestState = null; // {testing, ok, message}
  /* v284: un repintado externo (snapshot de apariencia/nube) no debe
     recrear la casilla mientras Julian escribe o pega la clave: en
     Android eso cierra el teclado y el foco programático no siempre
     lo reabre, así que la casilla parecía no aceptar texto. El
     repintado se difiere hasta que salga del campo. */
  let pendingExternalRedraw = false;
  /* v286: marca del toque en la casilla. El repintado externo se
     difiere desde el toque, no solo desde el foco: un snapshot
     entre pointerdown y focus recreaba el input y el teclado
     nunca abría. */
  let geminiKeyTapAt = 0;
  const beginThemePreview = () => {
    if (!themePreviewSnapshot) themePreviewSnapshot = clone(customization);
  };
  const restoreThemePreview = () => {
    if (!themePreviewSnapshot) return;
    Object.assign(customization, themePreviewSnapshot);
    themePreviewSnapshot = null;
    applyCustomizationStyles();
  };
  const sheetScopeKey = typeof getUiScopeKey === 'function' ? getUiScopeKey() : '';
  const sheetLifecycleId = (window.__customSheetLifecycleId || 0) + 1;
  window.__customSheetLifecycleId = sheetLifecycleId;
  console.debug('[modal lifecycle] opening Ajustes', { lifecycleId: sheetLifecycleId, rootChildrenBefore: root?.children.length || 0 });

  // Any redraw callback from this opening is invalid once the sheet is closed,
  // replaced by another modal, or a newer settings sheet is mounted.
  function drawSheet() {
    // Lote C: si el alcance cambió (cuenta/vista/niveles), no redibujar
    // el sheet viejo: reapertura fantasma con datos del alcance anterior.
    if (sheetMounted && sheetScopeKey && typeof getUiScopeKey === 'function'
        && getUiScopeKey() !== sheetScopeKey) {
      sheetOpen = false;
      window.__customSheetOpen = false;
      root?.querySelector('#sheet-backdrop')?.remove();
      return;
    }
    const activeSheet = root?.querySelector('#sheet-backdrop');
    if (!sheetOpen || window.__customSheetLifecycleId !== sheetLifecycleId || (sheetMounted && !activeSheet)) {
      console.warn('[modal lifecycle] blocked stale Ajustes redraw', {
        lifecycleId: sheetLifecycleId,
        currentLifecycleId: window.__customSheetLifecycleId,
        sheetOpen,
        activeSheetPresent: Boolean(activeSheet),
        rootChildren: root?.children.length || 0
      });
      console.trace('[modal lifecycle] stale Ajustes redraw caller');
      return;
    }
    const prevScroll = root.querySelector('.sheet-card')?.scrollTop || 0;
    const prevGeminiKeyInput = root.querySelector('#gemini-key-input');
    if (prevGeminiKeyInput) {
      geminiKeyDraft = prevGeminiKeyInput.value;
      /* v260: si Julian cerró el teclado, no devolverle el foco a
         la clave en el redibujo (eso reabría el teclado solo). */
      geminiKeyFocusState = document.activeElement === prevGeminiKeyInput
        && !(typeof shouldSuppressFocusRestore === 'function'
          && shouldSuppressFocusRestore(prevGeminiKeyInput)) ? {
        start: prevGeminiKeyInput.selectionStart,
        end: prevGeminiKeyInput.selectionEnd
      } : null;
    }
    const t = resolveThemePaletteSnapshot();
    const hasWallpaper = Boolean(customization.wallpaperDataUrl || customization.wallpaperSourceUrl);
    const hasCustomIcon = Boolean(customization.customIconDataUrl || customization.customIconSourceUrl);

    const COLOR_ROLES = [
      { key: 'customButtonColorHex', label: 'Botones', desc: 'Botones principales, pestaña activa e icono', current: t.primary },
      { key: 'customNumberColorHex', label: 'Números', desc: 'Importes, totales y celdas numéricas', current: t.customNumHex || t.textMain },
      { key: 'customPositiveColorHex', label: 'Positivo', desc: 'Ingresos, ahorro y excedente', current: t.secondary },
      { key: 'customNegativeColorHex', label: 'Gastos', desc: 'Deducciones, déficit y deudas', current: t.rose },
      { key: 'customTextColorHex', label: 'Texto', desc: 'Títulos y etiquetas generales', current: t.textMain },
      { key: 'customCardColorHex', label: 'Tarjetas', desc: 'Tarjetas, cabecera y barra inferior', current: t.cardBg },
      { key: 'customPageBgColorHex', label: 'Fondo', desc: 'Color de fondo de pantalla', current: t.pageBg },
      { key: 'customAccentColorHex', label: 'Etiquetas', desc: 'Nóminas extra, IRPF e insignias', current: t.violet }
    ];

    const activeRole = COLOR_ROLES.find(r => r.key === activeColorRoleKey) || null;
    const visibleTabs = getVisibleTabs();
    const hiddenMap = uiPrefs.hiddenTabs && typeof uiPrefs.hiddenTabs === 'object' ? uiPrefs.hiddenTabs : {};

    let bodyHtml = '';
    if (customSheetTab === 'APPEARANCE') {
      bodyHtml = `
        <div class="field-group"><div class="field-label" style="color:var(--text-main);font-size:0.84rem">Temas completos</div><div class="seasonal-theme-grid" role="radiogroup" aria-label="Temas completos">${Object.values(FULL_THEMES).map(st => `<button type="button" class="seasonal-theme-card ${customization.fullTheme === st.key ? 'selected' : ''}" data-full-theme="${st.key}" role="radio" aria-checked="${customization.fullTheme === st.key ? 'true' : 'false'}"><span class="theme-mode-preview theme-mode-preview-custom" style="--preview-bg:${st.key === 'PAPER' ? '#F3EAD8' : 'var(--bg-subtle)'};--preview-card:${st.key === 'PAPER' ? '#FFF9EC' : 'var(--bg-card)'};--preview-text:${st.previewSecondary};--preview-accent:${st.previewPrimary}" aria-hidden="true"><span class="theme-preview-top"></span><span class="theme-preview-card"></span><span class="theme-preview-accent"></span></span><span class="seasonal-theme-text"><span class="seasonal-theme-name">${esc(st.label)}</span><span class="seasonal-theme-desc">${esc(st.desc)}</span></span></button>`).join('')}</div></div>
        <!-- SEASONAL THEMES -->
        <div class="field-group">
          <div class="field-label" style="color:var(--text-main);font-size:0.84rem">Temas de temporada</div>
          <div class="seasonal-theme-grid" role="radiogroup" aria-label="Temas de temporada">
            ${(typeof SEASONAL_THEMES !== 'undefined' ? Object.values(SEASONAL_THEMES) : []).map(st => {
              const isSelected = customization.seasonalTheme === st.key;
              return `
                <button type="button" class="seasonal-theme-card ${isSelected ? 'selected' : ''}" data-seasonal-theme="${st.key}" role="radio" aria-checked="${isSelected ? 'true' : 'false'}">
                  <span class="theme-mode-preview theme-mode-preview-custom" style="--preview-bg:var(--bg-subtle);--preview-card:var(--bg-card);--preview-text:${st.previewSecondary};--preview-accent:${st.previewPrimary}" aria-hidden="true">
                    <span class="theme-preview-top"></span><span class="theme-preview-card"></span><span class="theme-preview-accent"></span>
                  </span>
                  <span class="seasonal-theme-text">
                    <span class="seasonal-theme-name">${esc(st.label)}</span>
                    <span class="seasonal-theme-desc">${esc(st.desc)}</span>
                  </span>
                </button>
              `;
            }).join('')}
          </div>
        </div>

        <!-- THEME MODE -->
        <div class="field-group">
          <div class="field-label" style="color:var(--text-main);font-size:0.84rem">Tema</div>
          <div class="theme-mode-grid" role="radiogroup" aria-label="Tema de la aplicación">
            ${[['SYSTEM', 'Sistema'], ['LIGHT', 'Claro'], ['DARK', 'Oscuro'], ['OLED_BLACK', 'Negro OLED']].map(([k, lbl]) => `
              <button type="button" class="theme-mode-card ${customization.themeMode === k ? 'selected' : ''}" data-theme-mode="${k}" role="radio" aria-checked="${customization.themeMode === k ? 'true' : 'false'}">
                <span class="theme-mode-preview theme-mode-preview-${k.toLowerCase()}" aria-hidden="true">
                  <span class="theme-preview-top"></span><span class="theme-preview-card"></span><span class="theme-preview-accent"></span>
                </span>
                <span class="theme-mode-label">${lbl}</span>
              </button>
            `).join('')}
          </div>
        </div>
        ${themePreviewSnapshot ? `<div class="theme-preview-actions" role="group" aria-label="Confirmar vista previa del tema"><span>Vista previa activa · todavía no se ha guardado</span><div><button type="button" class="btn btn-ghost" data-theme-preview-action="cancel">Cancelar</button><button type="button" class="btn btn-primary" data-theme-preview-action="apply">Aplicar tema</button></div></div>` : ''}

        <!-- TYPOGRAPHY -->
        <div class="field-group">
          <div class="field-label" style="color:var(--text-main);font-size:0.84rem">Tipografía</div>
          <div class="font-picker-grid" role="radiogroup" aria-label="Tipografía">
            ${(typeof FONT_FAMILIES !== 'undefined' ? Object.values(FONT_FAMILIES) : []).map(ff => {
              const isSelected = (customization.fontFamily || 'DEFAULT') === ff.key;
              return `
                <button type="button" class="font-picker-card ${isSelected ? 'selected' : ''}" data-font-family="${ff.key}" role="radio" aria-checked="${isSelected ? 'true' : 'false'}" style="font-family:${ff.stack}">
                  <span class="font-picker-sample">Aa <span class="tabular">12€</span></span>
                  <span class="font-picker-label">${esc(ff.label)}</span>
                </button>
              `;
            }).join('')}
          </div>
        </div>

        <!-- DENSITY & FONT SCALE -->
        <div class="field-group">
          <div class="field-label" style="color:var(--text-main);font-size:0.84rem">Densidad</div>
          <div class="pill-row">
            ${[['COMFORTABLE', 'Amplia'], ['COMPACT', 'Compacta']].map(([k, lbl]) => `
              <button type="button" class="choice-pill ${(customization.densityMode || 'COMFORTABLE') === k ? 'selected' : ''}" data-density-mode="${k}">${lbl}</button>
            `).join('')}
          </div>
        </div>

        <div class="field-group">
          <div class="field-label" style="color:var(--text-main);font-size:0.84rem">Tamaño de texto</div>
          <div class="pill-row">
            ${[['SM', 'Pequeño'], ['MD', 'Normal'], ['LG', 'Grande']].map(([k, lbl]) => `
              <button type="button" class="choice-pill ${(customization.fontScale || 'MD') === k ? 'selected' : ''}" data-font-scale="${k}">${lbl}</button>
            `).join('')}
          </div>
        </div>

        <!-- PALETTES COMPACT STRIP -->
        <div class="field-group">
          <div class="field-label" style="color:var(--text-main);font-size:0.84rem">Otras paletas</div>
          <div class="palette-strip">
            ${Object.entries(PALETTES).map(([key, p]) => `
              <button type="button" class="palette-pill ${customization.palette === key ? 'selected' : ''}" data-palette="${key}">
                <span class="swatch-pair" style="width:18px;height:18px">
                  <span class="swatch-main" style="display:block;width:16px;height:16px;background:${t.isDark ? p.dark.primary : p.light.primary}"></span>
                </span>
                <span>${esc(p.label)}</span>
              </button>
            `).join('')}
          </div>
        </div>

        <!-- GRANULAR COLOR EDITOR -->
        <div class="field-group">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
            <div class="field-label" style="color:var(--text-main);font-size:0.84rem">Colores al detalle</div>
            ${COLOR_ROLES.some(r => parseHexColor(customization[r.key])) ? `
              <button class="btn-ghost" id="btn-clear-all-colors" type="button" style="border:none;background:transparent;color:var(--primary);font-size:0.75rem;font-weight:700;cursor:pointer;padding:2px 4px">Todos en Auto</button>
            ` : ''}
          </div>
          <div class="color-role-grid">
            ${COLOR_ROLES.map(r => {
              const customVal = parseHexColor(customization[r.key]);
              const isActive = activeColorRoleKey === r.key;
              return `
                <button type="button" class="color-role-tile ${isActive ? 'active' : ''}" data-color-role="${r.key}">
                  <span class="color-role-dot" style="background:${r.current}"></span>
                  <span class="color-role-info">
                    <span class="color-role-name" style="display:block">${esc(r.label)}</span>
                    <span class="color-role-tag" style="display:block">${customVal ? 'Personalizado' : 'Auto'}</span>
                  </span>
                </button>
              `;
            }).join('')}
          </div>
          ${activeRole ? `
            <div class="color-editor-bar">
              <div class="color-editor-head">
                <div>
                  <div style="font-size:0.82rem;font-weight:700">${esc(activeRole.label)}</div>
                  <div style="font-size:0.72rem;color:var(--text-muted)">${esc(activeRole.desc)}</div>
                </div>
                ${parseHexColor(customization[activeRole.key]) ? `
                  <button type="button" class="btn" id="btn-reset-active-color" style="min-height:32px;padding:0.25rem 0.6rem;font-size:0.74rem">Auto</button>
                ` : ''}
              </div>
              <div class="color-dots-compact">
                ${COMPACT_COLOR_SWATCHES.map(c => {
                  const chosen = parseHexColor(customization[activeRole.key]) === c.hex;
                  return `<button type="button" class="color-dot ${chosen ? 'selected' : ''}" title="${esc(c.name)}" style="background:${c.hex};color:${isColorLight(c.hex) ? '#0F172A' : '#FFF'}" data-role-swatch="${c.hex}">
                    ${chosen ? '<svg class="ico" style="width:14px;height:14px" viewBox="0 0 24 24" fill="currentColor"><path d="M9 16.17 4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"/></svg>' : ''}
                  </button>`;
                }).join('')}
                <label class="color-wheel-label" title="Elegir cualquier color">
                  <input type="color" id="active-role-wheel" value="${parseHexColor(activeRole.current) || '#4F46E5'}" aria-label="Selector libre de color" />
                </label>
              </div>
            </div>
          ` : ''}
        </div>

        <!-- BACKGROUND -->
        <div class="field-group">
          <div class="field-label" style="color:var(--text-main);font-size:0.84rem">Fondo de pantalla</div>
          <div class="pill-row">
            ${[['SOLID', 'Sólido'], ['GRADIENT', 'Degradado'], ['IMAGE', 'Imagen']].map(([k, lbl]) => `
              <button class="choice-pill ${customization.backgroundMode === k ? 'selected' : ''}" data-bg-mode="${k}">${lbl}</button>
            `).join('')}
          </div>
          ${customization.backgroundMode === 'IMAGE' ? `
            <div style="display:flex;gap:8px;margin-top:4px">
              <button class="btn btn-tonal" style="flex:1" id="btn-pick-wallpaper">${hasWallpaper ? 'Cambiar imagen' : 'Elegir imagen'}</button>
              ${hasWallpaper ? `<button class="btn" id="btn-clear-wallpaper" style="color:var(--rose)">Quitar</button>` : ''}
            </div>
            ${hasWallpaper ? `
              <div style="margin-top:8px">
                <div style="display:flex;justify-content:space-between;align-items:baseline;font-size:0.8rem;gap:8px">
                  <span>Velo del fondo (oscurecer)</span>
                  <strong class="tabular">${Math.round(clamp(customization.wallpaperOverlayAlpha, 0, 0.9) * 100)}%</strong>
                </div>
                <input type="range" id="wallpaper-alpha-slider" aria-label="Velo del fondo para oscurecer la foto" min="0" max="90" value="${Math.round(clamp(customization.wallpaperOverlayAlpha, 0, 0.9) * 100)}" style="width:100%;min-height:44px" />
                <div style="font-size:0.72rem;color:var(--text-muted);margin-top:-2px">Se aplica al instante.</div>
              </div>
            ` : ''}
          ` : ''}
        </div>

        <!-- APP ICON -->
        <div class="field-group">
          <div class="field-label" style="color:var(--text-main);font-size:0.84rem">Icono de la app</div>
          <div class="pill-row">
            ${[['EURO_MONOGRAM', 'Monograma €'], ['VECTOR_ICON', 'Icono'], ['CUSTOM_IMAGE', 'Imagen']].map(([k, lbl]) => `
              <button class="choice-pill ${customization.appIconMode === k ? 'selected' : ''}" data-icon-mode="${k}">${lbl}</button>
            `).join('')}
          </div>
          <div class="pill-row" style="margin-top:4px">
            ${[['ROUNDED', 'Cuadrado'], ['CIRCLE', 'Circular']].map(([k, lbl]) => `
              <button class="choice-pill ${customization.iconShape === k ? 'selected' : ''}" data-icon-shape="${k}">${lbl}</button>
            `).join('')}
          </div>
          ${customization.appIconMode === 'VECTOR_ICON' ? `
            <div class="vector-grid" style="margin-top:4px">
              ${Object.entries(VECTOR_ICONS).map(([k, v]) => `
                <button class="vector-chip ${customization.vectorIcon === k ? 'selected' : ''}" data-vector="${k}">
                  <svg class="ico" viewBox="0 0 24 24" fill="currentColor"><path d="${v.path}"/></svg>
                  ${esc(v.label)}
                </button>
              `).join('')}
            </div>
          ` : ''}
          ${customization.appIconMode === 'CUSTOM_IMAGE' ? `
            <div style="display:flex;gap:8px;margin-top:4px">
              <button class="btn btn-tonal" style="flex:1" id="btn-pick-icon">${hasCustomIcon ? 'Cambiar foto' : 'Elegir foto'}</button>
              ${hasCustomIcon ? `<button class="btn" id="btn-clear-icon" style="color:var(--rose)">Quitar</button>` : ''}
            </div>
          ` : ''}
          <div style="font-size:0.74rem;color:var(--text-muted);margin-top:4px;line-height:1.4">En móvil, el icono ya instalado puede no cambiar.</div>
        </div>

        <!-- AUTO PRIVACY -->
        <div class="field-group">
          <div class="field-label" style="color:var(--text-main);font-size:0.84rem">Privacidad automática</div>
          <div style="font-size:0.76rem;color:var(--text-muted)">Difumina los importes. El ojo superior los vuelve a mostrar.</div>
          <div class="tab-pref-row" style="margin-top:4px">
            <div style="min-width:0">
              <div style="font-size:0.84rem;font-weight:700">Al salir o ir a segundo plano</div>
              <div style="font-size:0.73rem;color:var(--text-muted)">Al cambiar de app o pestaña</div>
            </div>
            <button type="button"
              class="switch-toggle ${customization.autoPrivacyOnBackground ? 'on' : ''}"
              id="toggle-auto-privacy-bg"
              aria-pressed="${customization.autoPrivacyOnBackground ? 'true' : 'false'}"
              aria-label="Difuminar importes en segundo plano"></button>
          </div>
          <div style="margin-top:6px">
            <div style="font-size:0.78rem;color:var(--text-muted);margin-bottom:4px">Tras tiempo sin tocar la pantalla</div>
            <div class="pill-row">
              ${[[0, 'Desactivado'], [30, '30 s'], [60, '1 min'], [180, '3 min']].map(([sec, lbl]) => `
                <button type="button" class="choice-pill ${Number(customization.autoPrivacyIdleSec || 0) === sec ? 'selected' : ''}" data-auto-privacy-idle="${sec}">${lbl}</button>
              `).join('')}
            </div>
          </div>
        </div>

        <div class="field-group" id="app-lock-settings"></div>

        <button class="btn btn-ghost btn-block" id="btn-reset-customization" style="color:var(--rose)">Restablecer apariencia original</button>
      `;
    } else if (customSheetTab === 'TABS') {
      const hhMembership = getMembershipHouseholdCode();
      const hhOwnView = Boolean(hhMembership && typeof isOwnDataView === 'function' && isOwnDataView());
      const hhPointer = (!hhMembership && cloudState.user && typeof readHouseholdPointer === 'function')
        ? readHouseholdPointer(cloudState.user.uid) : null;
      // Lote B: 7 pestañas, titular = lo que comparte, receptor = lo
      // que recibe.
      const hhLevels = hhMembership && typeof householdLevelsForCount === 'function'
        ? householdLevelsForCount() : getMembershipShareLevels();
      const hhSharedLabels = hhMembership && cloudState.householdMetaExists
        ? [`${countSharedLevels(hhLevels)} de ${SHAREABLE_TABS.length} pestañas: ${formatShareLevelsSummaryEs(hhLevels)}`]
        : (hhMembership ? ['cargando acceso…'] : []);
      bodyHtml = `
        <div class="field-group">
          <div class="field-label" style="color:var(--text-main);font-size:0.84rem">Hogar compartido</div>
          <div style="font-size:0.82rem;color:var(--text-muted);line-height:1.45">
            ${!cloudState.user
              ? 'Como invitado no hay hogar: iniciá sesión con Google.'
              : hhMembership
                ? `<strong style="color:var(--text-main)">${hhOwnView ? 'Hogar oculto · viendo lo propio' : 'Hogar activo'} · ${esc(hhMembership)}</strong><br>${esc(hhSharedLabels.join(', ') || 'Sin pestañas compartidas (todo individual)')}. ${hhOwnView ? 'Estás viendo tus datos propios, editables; lo compartido no se mezcla.' : 'Las secciones no compartidas se ven con tus propios datos.'}`
                : hhPointer
                  ? `<strong style="color:var(--text-main)">Sos miembro del hogar ${esc(hhPointer.code)}</strong>, pero esta sesión quedó individual.`
                  : 'Modo individual.'}
          </div>
          ${hhMembership && cloudState.householdMetaExists && cloudState.householdOwnerUid !== cloudState.user?.uid ? `<div class="data-view-toggle" role="group" aria-label="Ver datos compartidos o propios" style="align-self:flex-start">
            <button type="button" data-tabs-data-view="shared" aria-pressed="${hhOwnView ? 'false' : 'true'}">Compartido</button>
            <button type="button" data-tabs-data-view="own" aria-pressed="${hhOwnView ? 'true' : 'false'}">Propio</button>
          </div>` : ''}
          <button type="button" class="btn btn-tonal" id="btn-tabs-household" style="min-height:48px">${hhPointer ? 'Reparar acceso al hogar' : 'Abrir Hogar compartido'}</button>
        </div>

        <div class="field-group">
          <div class="field-label" style="color:var(--text-main);font-size:0.84rem">Pestaña al abrir la app</div>
          <div style="font-size:0.78rem;color:var(--text-muted)">Pantalla que se abre al entrar.</div>
          <div class="pill-row" style="margin-top:2px">
            ${visibleTabs.map(tab => `
              <button type="button" class="choice-pill ${getInitialTabKey() === tab.key ? 'selected' : ''}" data-startup-tab="${tab.key}" style="min-width:calc(50% - 0.25rem)">${esc(tab.label)}</button>
            `).join('')}
          </div>
        </div>

        <div class="field-group">
          <div class="field-label" style="color:var(--text-main);font-size:0.84rem">Pestañas visibles</div>
          <div style="font-size:0.78rem;color:var(--text-muted)">Ocultá las que no uses.</div>
          <div class="tab-pref-list" style="margin-top:2px">
            ${ALL_TABS.map(tab => {
              const isVisible = !hiddenMap[tab.key];
              const isLastVisible = isVisible && visibleTabs.length <= 1;
              return `
                <div class="tab-pref-row">
                  <div style="min-width:0">
                    <div style="font-size:0.86rem;font-weight:700">${esc(tab.label)}</div>
                    <div style="font-size:0.74rem;color:var(--text-muted)">${esc(tab.desc)}</div>
                  </div>
                  <button type="button"
                    class="switch-toggle ${isVisible ? 'on' : ''}"
                    data-toggle-tab="${tab.key}"
                    aria-pressed="${isVisible ? 'true' : 'false'}"
                    aria-label="Mostrar u ocultar ${esc(tab.label)}"
                    ${isLastVisible ? 'disabled title="Debe quedar al menos una pestaña visible"' : ''}></button>
                </div>
              `;
            }).join('')}
          </div>
        </div>
      `;
    } else {
      bodyHtml = `
        <!-- v316: SESIONES Y DISPOSITIVOS -->
        ${typeof renderDevicesHtml === 'function' ? renderDevicesHtml({
          signedIn: Boolean(cloudState.user),
          devices: cloudState.user && typeof readDeviceRegistry === 'function'
            ? readDeviceRegistry(cloudState.user.uid) : [],
          currentId: typeof currentDeviceId === 'function' ? currentDeviceId() : '',
          escFn: esc
        }) : ''}

        <!-- JSON BACKUP -->
        <div class="field-group">
          <div class="field-label" style="color:var(--text-main);font-size:0.84rem">Copia de seguridad (JSON)</div>
          <div style="font-size:0.78rem;color:var(--text-muted)">Todos tus datos en un archivo JSON.</div>
          <div class="backup-actions-col">
            <button class="btn btn-tonal" id="sheet-export-json" type="button">Exportar copia de seguridad</button>
            <button class="btn" id="sheet-import-json" type="button">Importar copia de seguridad</button>
          </div>
          <div style="font-size:0.78rem;color:var(--text-muted);margin-top:0.65rem">
            <strong style="color:var(--text-main)">Instantánea de seguridad local</strong><br>
            ${(() => { const snap = typeof readSafetySnapshot === 'function' ? readSafetySnapshot() : null; return snap ? `Guardada el ${esc(new Date(snap.at).toLocaleString('es-ES'))} · ${esc(snap.label || 'antes de una acción masiva')}. Solo acá.` : 'Todavía no hay ninguna.'; })()}
          </div>
          <div class="backup-actions-col">
            <button class="btn" id="sheet-restore-safety" type="button" ${typeof readSafetySnapshot === 'function' && readSafetySnapshot() ? '' : 'disabled'}>Restaurar instantánea de seguridad</button>
          </div>
          <div style="font-size:0.78rem;color:var(--text-muted);margin-top:0.65rem">
            <strong style="color:var(--text-main)">Diagnóstico local</strong><br>
            ${window.__economiaErrorLog?.read?.().length || 0} error(es) en este dispositivo. No se envían a ningún servidor.
          </div>
          ${window.__economiaStorageMeter?.html?.() || ''}
          <div class="backup-actions-col">
            <button class="btn" id="sheet-copy-error-log" type="button">Copiar log de errores</button>
            <button class="btn btn-ghost" id="sheet-clear-error-log" type="button">Borrar log de errores</button>
            ${cloudState.user ? '<button class="btn btn-ghost" id="sheet-delete-account" type="button" style="color:var(--danger,#e5484d)">Borrar mi cuenta y datos…</button>' : ''}
          </div>
        </div>

        <!-- GEMINI API KEY -->
        <div class="field-group">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
            <div class="field-label" style="color:var(--text-main);font-size:0.84rem">Inteligencia Artificial (Gemini 3.5 Flash-Lite)</div>
            <span class="pill-badge ${((geminiKeyDraft ?? customization.geminiApiKey) || '').trim() ? 'badge-emerald' : 'badge-violet'}" style="font-size:0.7rem">
              ${((geminiKeyDraft ?? customization.geminiApiKey) || '').trim() ? 'API Key activa' : 'Pendiente de clave'}
            </span>
          </div>
          <div style="font-size:0.78rem;color:var(--text-muted)">Clave gratuita de Google AI Studio, guardada solo en este dispositivo.</div>
          <div style="font-size:0.78rem;color:var(--text-muted);white-space:pre-line">${esc(typeof geminiUsageLabel === 'function' ? geminiUsageLabel() : 'Peticiones a Gemini hoy: 0.')}</div>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <input class="input" id="gemini-key-input" name="gemini-key-field" type="${showGeminiKeyPlain ? 'text' : 'password'}" placeholder="Pega aquí tu API Key (AIza...)" value="${esc(geminiKeyDraft ?? customization.geminiApiKey ?? '')}" autocomplete="off" data-lpignore="true" data-1p-ignore="true" autocapitalize="none" autocorrect="off" spellcheck="false" inputmode="text" enterkeyhint="done" aria-label="Clave API de Gemini" style="flex:1;min-width:180px" />
            <button class="btn" id="btn-sheet-toggle-key-vis" type="button" title="Mostrar u ocultar clave" style="padding:0.45rem 0.7rem">${showGeminiKeyPlain ? 'Ocultar' : 'Ver'}</button>
            <button class="btn btn-ghost" id="btn-clear-gemini-key" type="button" title="Borrar la clave API guardada">Borrar</button>
            <button class="btn" id="btn-test-gemini-key" type="button" title="Probar la clave con una llamada mínima a Gemini" ${geminiKeyTestState?.testing ? 'disabled' : ''}>${geminiKeyTestState?.testing ? 'Probando…' : 'Probar clave'}</button>
            <button class="btn btn-primary" id="btn-save-gemini-key" type="button">Guardar</button>
          </div>
          <div id="gemini-key-test-status" aria-live="polite" style="font-size:0.78rem;min-height:1rem;color:${geminiKeyTestState ? (geminiKeyTestState.ok ? 'var(--success,#2e9e5b)' : 'var(--danger,#e5484d)') : 'var(--text-muted)'}">${esc(geminiKeyTestState?.message || 'Probar clave casi no consume cuota.')}</div>
          <div style="font-size:0.74rem;color:var(--text-muted);display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap">
            <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer" style="color:var(--primary);font-weight:700;text-decoration:none">Obtener clave gratis ↗</a>
          </div>
        </div>
      `;
    }

    const appearanceSyncBadgeHtml = (() => {
      if (!cloudState.user) {
        return `<span class="pill-badge" id="sheet-appearance-status-badge" style="font-size:0.68rem;background:var(--bg-subtle);color:var(--text-muted);border:1px solid var(--border)">Solo local · Invitado</span>`;
      }
      const isPending = Boolean(appearanceCloudTimer || appearanceCloudInFlight || hasPendingAppearanceSync(cloudState.user.uid));
      return isPending
        ? `<span class="pill-badge badge-violet" id="sheet-appearance-status-badge" style="font-size:0.68rem">Sincronizando ajustes...</span>`
        : `<span class="pill-badge badge-emerald" id="sheet-appearance-status-badge" style="font-size:0.68rem">Sincronizado con Google</span>`;
    })();

    root.innerHTML = `
      <div class="modal-backdrop sheet-backdrop" id="sheet-backdrop">
        <div class="sheet-card" role="dialog" aria-modal="true">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px">
            <div>
              <div style="display:flex;align-items:center;gap:0.5rem;flex-wrap:wrap">
                <div class="modal-title">Ajustes y personalización</div>
                ${appearanceSyncBadgeHtml}
              </div>
              <div style="font-size:0.78rem;color:var(--text-muted)">Apariencia, pestañas e IA</div>
            </div>
            <button class="icon-btn" id="sheet-close" type="button" title="Cerrar ajustes" aria-label="Cerrar ajustes">
              <svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
            </button>
          </div>

          <div class="sheet-tabs" role="tablist">
            <button type="button" class="sheet-tab-btn ${customSheetTab === 'APPEARANCE' ? 'active' : ''}" data-sheet-tab="APPEARANCE">Apariencia</button>
            <button type="button" class="sheet-tab-btn ${customSheetTab === 'TABS' ? 'active' : ''}" data-sheet-tab="TABS">Pestañas</button>
            <button type="button" class="sheet-tab-btn ${customSheetTab === 'AI_DATA' ? 'active' : ''}" data-sheet-tab="AI_DATA">IA y datos</button>
          </div>

          <div style="margin-top:14px;padding-top:10px;border-top:1px solid var(--border);text-align:center;color:var(--text-muted);font-size:0.74rem" aria-label="Versión de la aplicación">Versión de la app <strong style="color:var(--text-secondary)">v317</strong></div>

          ${bodyHtml}
        </div>
      </div>
    `;

    sheetMounted = true;
    console.debug('[modal lifecycle] Ajustes mounted', {
      lifecycleId: sheetLifecycleId,
      rootChildren: root.children.length,
      sheetBackdrops: root.querySelectorAll('#sheet-backdrop').length
    });
    const newSheetCard = root.querySelector('.sheet-card');
    if (newSheetCard && prevScroll > 0) newSheetCard.scrollTop = prevScroll;

    document.getElementById('sheet-close').onclick = closeModal;
    document.getElementById('sheet-backdrop').onclick = e => { if (e.target.id === 'sheet-backdrop') closeModal(); };

    document.querySelectorAll('[data-sheet-tab]').forEach(b => b.onclick = () => {
      if (themePreviewSnapshot && b.dataset.sheetTab !== 'APPEARANCE') {
        showToast('Aplica o cancela la vista previa antes de cambiar de sección');
        return;
      }
      customSheetTab = b.dataset.sheetTab;
      if (newSheetCard) newSheetCard.scrollTop = 0;
      drawSheet();
    });

    if (customSheetTab === 'APPEARANCE') {
      document.querySelectorAll('[data-full-theme]').forEach(b => b.onclick = () => {
        const key = b.dataset.fullTheme;
        if (!FULL_THEMES[key]) return;
        beginThemePreview();
        customization.fullTheme = key; customization.seasonalTheme = 'NONE';
        customization.customPageBgColorHex = null; customization.customCardColorHex = null;
        customization.customTextColorHex = null; customization.customButtonColorHex = null; customization.customAccentColorHex = null;
        applyCustomizationStyles(); drawSheet();
      });

      document.querySelectorAll('[data-theme-preview-action]').forEach(b => b.onclick = () => {
        const action = b.dataset.themePreviewAction;
        if (action === 'apply' && themePreviewSnapshot) {
          themePreviewSnapshot = null;
          saveCustomization();
          showToast('Tema aplicado');
        } else if (action === 'cancel') {
          restoreThemePreview();
        }
        drawSheet();
      });

      document.querySelectorAll('[data-seasonal-theme]').forEach(b => b.onclick = () => {
        const key = b.dataset.seasonalTheme;
        const st = typeof SEASONAL_THEMES !== 'undefined' ? SEASONAL_THEMES[key] : null;
        if (!st) return;
        beginThemePreview();
        customization.seasonalTheme = st.key;
        customization.fullTheme = 'NONE';
        customization.palette = st.palette;
        customization.themeMode = st.themeMode;
        if (customization.backgroundMode !== 'IMAGE' || st.key === 'NEUTRO') {
          customization.backgroundMode = st.backgroundMode;
        }
        customization.customButtonColorHex = null;
        customization.customAccentColorHex = null;
        customization.customPageBgColorHex = null;
        customization.customCardColorHex = null;
        applyCustomizationStyles(); drawSheet();
      });

      document.querySelectorAll('[data-theme-mode]').forEach(b => b.onclick = () => {
        beginThemePreview();
        customization.themeMode = b.dataset.themeMode;
        applyCustomizationStyles(); drawSheet();
      });

      document.querySelectorAll('[data-font-family]').forEach(b => b.onclick = () => {
        const fKey = b.dataset.fontFamily;
        if (typeof FONT_FAMILIES !== 'undefined' && !FONT_FAMILIES[fKey]) return;
        customization.fontFamily = fKey;
        saveCustomization(); applyCustomizationStyles(); drawSheet();
      });

      document.querySelectorAll('[data-density-mode]').forEach(b => b.onclick = () => {
        customization.densityMode = b.dataset.densityMode;
        saveCustomization(); applyCustomizationStyles(); drawSheet();
      });

      document.querySelectorAll('[data-font-scale]').forEach(b => b.onclick = () => {
        const req = b.dataset.fontScale;
        const val = typeof normalizeFontScale === 'function' ? normalizeFontScale(req) : req;
        customization.fontScale = val;
        saveCustomization();
        applyCustomizationStyles();
        drawSheet();
      });

      document.querySelectorAll('[data-palette]').forEach(b => b.onclick = () => {
        customization.seasonalTheme = 'NONE';
        customization.fullTheme = 'NONE';
        customization.palette = b.dataset.palette;
        customization.customButtonColorHex = null;
        customization.customAccentColorHex = null;
        saveCustomization(); applyCustomizationStyles(); drawSheet();
      });

      const clearAllBtn = document.getElementById('btn-clear-all-colors');
      if (clearAllBtn) {
        clearAllBtn.onclick = () => {
          COLOR_ROLES.forEach(r => { customization[r.key] = null; });
          saveCustomization(); applyCustomizationStyles(); drawSheet();
          showToast('Colores en automático según la paleta');
        };
      }

      document.querySelectorAll('[data-color-role]').forEach(b => b.onclick = () => {
        const roleKey = b.dataset.colorRole;
        activeColorRoleKey = activeColorRoleKey === roleKey ? null : roleKey;
        drawSheet();
      });

      const resetRoleBtn = document.getElementById('btn-reset-active-color');
      if (resetRoleBtn && activeRole) {
        resetRoleBtn.onclick = () => {
          customization[activeRole.key] = null;
          saveCustomization(); applyCustomizationStyles(); drawSheet();
        };
      }

      document.querySelectorAll('[data-role-swatch]').forEach(b => b.onclick = () => {
        if (!activeRole) return;
        customization[activeRole.key] = b.dataset.roleSwatch;
        saveCustomization(); applyCustomizationStyles(); drawSheet();
      });

      const wheelInput = document.getElementById('active-role-wheel');
      if (wheelInput && activeRole) {
        wheelInput.oninput = e => {
          const hex = parseHexColor(e.target.value);
          if (hex) {
            customization[activeRole.key] = hex;
            saveCustomization(); applyCustomizationStyles();
            const activeTileDot = root.querySelector(`[data-color-role="${activeRole.key}"] .color-role-dot`);
            const activeTileTag = root.querySelector(`[data-color-role="${activeRole.key}"] .color-role-tag`);
            if (activeTileDot) activeTileDot.style.background = hex;
            if (activeTileTag) activeTileTag.textContent = 'Personalizado';
          }
        };
        wheelInput.onchange = () => drawSheet();
      }

      document.querySelectorAll('[data-bg-mode]').forEach(b => b.onclick = () => {
        const mode = b.dataset.bgMode;
        if (mode === 'IMAGE' && !hasWallpaper) {
          document.getElementById('wallpaper-file-input').click();
          return;
        }
        customization.seasonalTheme = 'NONE';
        customization.backgroundMode = mode;
        saveCustomization(); applyCustomizationStyles(); drawSheet();
      });

      const autoBgBtn = document.getElementById('toggle-auto-privacy-bg');
      if (autoBgBtn) autoBgBtn.onclick = () => {
        customization.autoPrivacyOnBackground = !customization.autoPrivacyOnBackground;
        saveCustomization();
        if (typeof resetAutoPrivacyIdleTimer === 'function') resetAutoPrivacyIdleTimer();
        drawSheet();
      };

      document.querySelectorAll('[data-auto-privacy-idle]').forEach(b => b.onclick = () => {
        const sec = Number(b.dataset.autoPrivacyIdle) || 0;
        customization.autoPrivacyIdleSec = [0, 30, 60, 180].includes(sec) ? sec : 0;
        saveCustomization();
        if (typeof resetAutoPrivacyIdleTimer === 'function') resetAutoPrivacyIdleTimer();
        drawSheet();
      });

      const pickWallBtn = document.getElementById('btn-pick-wallpaper');
      if (pickWallBtn) pickWallBtn.onclick = () => document.getElementById('wallpaper-file-input').click();
      const clrWall = document.getElementById('btn-clear-wallpaper');
      if (clrWall) clrWall.onclick = () => {
        customization.wallpaperDataUrl = null;
        customization.wallpaperSourceUrl = '';
        if (customization.backgroundMode === 'IMAGE') customization.backgroundMode = 'SOLID';
        saveCustomization(); applyCustomizationStyles(); drawSheet();
      };

      const slider = document.getElementById('wallpaper-alpha-slider');
      if (slider) slider.oninput = e => {
        customization.wallpaperOverlayAlpha = clamp(Number(e.target.value) / 100, 0, 0.9);
        saveCustomization(); applyCustomizationStyles();
        const pctLbl = slider.previousElementSibling?.querySelector('strong');
        if (pctLbl) pctLbl.textContent = `${Math.round(customization.wallpaperOverlayAlpha * 100)}%`;
      };

      document.querySelectorAll('[data-icon-mode]').forEach(b => b.onclick = () => {
        const mode = b.dataset.iconMode;
        if (mode === 'CUSTOM_IMAGE' && !hasCustomIcon) {
          document.getElementById('icon-file-input').click();
          return;
        }
        customization.appIconMode = mode;
        saveCustomization(); applyCustomizationStyles(); drawSheet();
      });

      document.querySelectorAll('[data-icon-shape]').forEach(b => b.onclick = () => {
        customization.iconShape = b.dataset.iconShape;
        saveCustomization(); applyCustomizationStyles(); drawSheet();
      });

      document.querySelectorAll('[data-vector]').forEach(b => b.onclick = () => {
        customization.vectorIcon = b.dataset.vector;
        customization.appIconMode = 'VECTOR_ICON';
        saveCustomization(); applyCustomizationStyles(); drawSheet();
      });

      const pickIconBtn = document.getElementById('btn-pick-icon');
      if (pickIconBtn) pickIconBtn.onclick = () => document.getElementById('icon-file-input').click();
      const clrIcon = document.getElementById('btn-clear-icon');
      if (clrIcon) clrIcon.onclick = () => {
        customization.customIconDataUrl = null;
        customization.customIconSourceUrl = '';
        if (customization.appIconMode === 'CUSTOM_IMAGE') customization.appIconMode = 'EURO_MONOGRAM';
        saveCustomization(); applyCustomizationStyles(); drawSheet();
      };

      document.getElementById('btn-reset-customization').onclick = () => {
        showConfirmDialog({
          title: '¿Restablecer apariencia original?',
          message: 'Volverán los colores, fondo e icono predeterminados de Finanzas Personales.',
          confirmLabel: 'Restablecer',
          onConfirm: () => {
            const keepKey = customization.geminiApiKey;
            customization = { ...defaultCustomization(), geminiApiKey: keepKey };
            activeColorRoleKey = null;
            saveCustomization();
            applyCustomizationStyles();
            showToast('Apariencia restablecida');
          }
        });
      };
    } else if (customSheetTab === 'TABS') {
      const hhBtn = document.getElementById('btn-tabs-household');
      if (hhBtn) hhBtn.onclick = () => { if (typeof openHouseholdModal === 'function') openHouseholdModal(); };
      document.querySelectorAll('[data-tabs-data-view]').forEach(b => {
        b.disabled = typeof dataViewSwitchInFlight !== 'undefined' && dataViewSwitchInFlight;
        b.onclick = async () => {
          if (typeof dataViewSwitchInFlight !== 'undefined' && dataViewSwitchInFlight) return;
          document.querySelectorAll('[data-tabs-data-view]').forEach(x => { x.disabled = true; });
          if (typeof setDataView === 'function') await setDataView(b.dataset.tabsDataView);
          drawSheet();
        };
      });
      document.querySelectorAll('[data-startup-tab]').forEach(b => b.onclick = () => {
        uiPrefs.startupTab = b.dataset.startupTab;
        uiPrefs.homeTabMigrated = true;
        saveUiPrefs();
        drawSheet();
        showToast(`La app abrirá en ${ALL_TABS.find(x => x.key === uiPrefs.startupTab)?.label || ''}`);
      });

      document.querySelectorAll('[data-toggle-tab]').forEach(b => b.onclick = () => {
        const key = b.dataset.toggleTab;
        // Guarda anti doble-toque/clic fantasma: un segundo clic sintético
        // sobre el mismo interruptor lo apagaba al instante.
        const nowMs = Date.now();
        if (window.__lastTabToggle && window.__lastTabToggle.key === key &&
            nowMs - window.__lastTabToggle.at < 350) return;
        window.__lastTabToggle = { key, at: nowMs };
        if (!uiPrefs.hiddenTabs || typeof uiPrefs.hiddenTabs !== 'object') uiPrefs.hiddenTabs = {};
        const currentlyHidden = Boolean(uiPrefs.hiddenTabs[key]);
        if (!currentlyHidden && getVisibleTabs().length <= 1) {
          showToast('Debe quedar al menos una pestaña visible');
          return;
        }
        if (currentlyHidden) delete uiPrefs.hiddenTabs[key];
        else uiPrefs.hiddenTabs[key] = true;
        uiPrefs.hiddenTabsUpdatedAt = nowMs;
        // v168: registro local autoritativo de este dispositivo; ningún
        // snapshot de otra sesión puede volver a apagarlo.
        if (typeof rememberLocalHiddenTabs === 'function') rememberLocalHiddenTabs();
        applyTabVisibility();
        saveUiPrefs();
        if (typeof scheduleAppearanceCloudSave === 'function') scheduleAppearanceCloudSave(true);
        drawSheet();
        const tabLabel = (ALL_TABS.find(t => t.key === key) || {}).label || key;
        showToast(currentlyHidden ? `${tabLabel} visible en este dispositivo` : `${tabLabel} oculta en este dispositivo`);
      });
    } else {
      const geminiKeyInput = document.getElementById('gemini-key-input');
      if (geminiKeyInput) {
        geminiKeyInput.oninput = () => { geminiKeyDraft = geminiKeyInput.value; customization.geminiApiKey = geminiKeyInput.value.trim(); saveCustomization(true); geminiKeyTestState = null; const st = document.getElementById('gemini-key-test-status'); if (st) st.textContent = 'Clave modificada: tocá Probar clave para verificarla.'; };
        geminiKeyInput.onkeydown = e => {
          if (e.key === 'Enter') {
            e.preventDefault();
            document.getElementById('btn-save-gemini-key')?.click();
          }
        };
        geminiKeyInput.addEventListener('pointerdown', () => { geminiKeyTapAt = Date.now(); }, { passive: true });
        /* v289: foco nativo sin scroll animado ni handlers triples:
           eso peleaba con la apertura del teclado en Android. */
        geminiKeyInput.onblur = () => {
          if (!pendingExternalRedraw) return;
          pendingExternalRedraw = false;
          setTimeout(() => { if (sheetOpen) drawSheet(); }, 60);
        };
        if (geminiKeyFocusState) {
          const focusState = geminiKeyFocusState;
          geminiKeyFocusState = null;
          requestAnimationFrame(() => {
            if (!geminiKeyInput.isConnected) return;
            if (typeof shouldSuppressFocusRestore === 'function'
                && shouldSuppressFocusRestore(geminiKeyInput)) return;
            try {
              geminiKeyInput.focus({ preventScroll: true });
              const len = geminiKeyInput.value.length;
              geminiKeyInput.setSelectionRange(
                Math.min(focusState.start ?? len, len),
                Math.min(focusState.end ?? len, len)
              );
            } catch (_) {}
          });
        }
      }

      document.getElementById('btn-sheet-toggle-key-vis').onclick = () => {
        showGeminiKeyPlain = !showGeminiKeyPlain;
        geminiKeyDraft = document.getElementById('gemini-key-input')?.value ?? geminiKeyDraft ?? customization.geminiApiKey ?? '';
        /* Toque explícito en Mostrar/Ocultar: seguir editando. */
        if (typeof clearKeyboardDismissed === 'function') {
          clearKeyboardDismissed(document.getElementById('gemini-key-input'));
        }
        geminiKeyFocusState = { start: geminiKeyDraft.length, end: geminiKeyDraft.length };
        drawSheet();
      };

      document.getElementById('btn-clear-gemini-key').onclick = () => {
        geminiKeyTestState = null;
        geminiKeyDraft = '';
        customization.geminiApiKey = '';
        saveCustomization(true);
        if (typeof clearKeyboardDismissed === 'function') {
          clearKeyboardDismissed(document.getElementById('gemini-key-input'));
        }
        geminiKeyFocusState = { start: 0, end: 0 };
        drawSheet();
        showToast('API Key eliminada');
      };

      document.getElementById('btn-test-gemini-key').onclick = async () => {
        if (geminiKeyTestState?.testing) return;
        const val = (document.getElementById('gemini-key-input')?.value ?? geminiKeyDraft ?? customization.geminiApiKey ?? '').trim();
        geminiKeyDraft = document.getElementById('gemini-key-input')?.value ?? geminiKeyDraft;
        geminiKeyTestState = { testing: true, ok: false, message: 'Probando la clave con Gemini…' };
        drawSheet();
        const result = typeof geminiTestApiKey === 'function'
          ? await geminiTestApiKey(val)
          : { ok: false, message: 'No se pudo probar la clave en esta versión.' };
        geminiKeyTestState = { testing: false, ok: Boolean(result.ok), message: result.message };
        if (sheetOpen) drawSheet();
        showToast(result.ok ? 'Clave de Gemini válida' : 'La clave no pasó la prueba');
      };

      document.getElementById('btn-save-gemini-key').onclick = () => {
        const val = (document.getElementById('gemini-key-input')?.value ?? '').trim();
        geminiKeyDraft = val;
        customization.geminiApiKey = val;
        saveCustomization(true);
        drawSheet();
        showToast(val ? 'API Key de Gemini guardada en tu navegador' : 'API Key eliminada');
      };

      document.getElementById('sheet-export-json').onclick = exportBackupJson;
      document.getElementById('sheet-import-json').onclick = () => document.getElementById('json-import-input').click();
      const restoreSafetyBtn = document.getElementById('sheet-restore-safety');
      if (restoreSafetyBtn) restoreSafetyBtn.onclick = () => restoreSafetySnapshot();
      const copyLogBtn = document.getElementById('sheet-copy-error-log');
      if (copyLogBtn) copyLogBtn.onclick = async () => {
        try { await window.__economiaErrorLog.copy(); showToast('Log de errores copiado'); }
        catch (_) { showToast('No se pudo copiar el log'); }
      };
      document.querySelectorAll('[data-revoke-device]').forEach(btn => {
        btn.onclick = () => {
          const deviceId = btn.dataset.revokeDevice;
          showConfirmDialog({
            title: '¿Cerrar sesión en ese dispositivo?',
            message: 'Ese dispositivo cerrará su sesión cuando vuelva a abrir la app y sincronice. No es instantáneo: si no la abre, la sesión sigue ahí hasta que la abra. Tu sesión en este dispositivo no se toca.',
            confirmLabel: 'Cerrar sesión ahí',
            isDestructive: false,
            onConfirm: () => {
              const done = typeof revokeOtherDevice === 'function'
                && revokeOtherDevice(deviceId);
              showToast(done
                ? 'Listo: ese dispositivo cerrará sesión al abrir y sincronizar.'
                : 'No se pudo cerrar sesión en ese dispositivo.');
              drawSheet();
            }
          });
        };
      });
      const deleteAccountBtn = document.getElementById('sheet-delete-account');
      if (deleteAccountBtn) deleteAccountBtn.onclick = () => { if (typeof deleteMyAccountAndData === 'function') deleteMyAccountAndData(); };
      const clearLogBtn = document.getElementById('sheet-clear-error-log');
      if (clearLogBtn) clearLogBtn.onclick = () => {
        window.__economiaErrorLog?.clear?.(); drawSheet(); showToast('Log de errores borrado');
      };
    }

    if (themePreviewSnapshot) {
      root.querySelectorAll('#sheet-backdrop button, #sheet-backdrop input, #sheet-backdrop select').forEach(control => {
        if (!control.matches('#sheet-close, [data-full-theme], [data-seasonal-theme], [data-theme-mode], [data-theme-preview-action]')) control.disabled = true;
      });
    }
  }

  // Replace any stale modal before mounting exactly one settings sheet.
  root.querySelectorAll('.modal-backdrop, .sheet-backdrop').forEach(el => el.remove());
  root.innerHTML = '';
  drawSheet();
  window._redrawCustomSheet = () => {
    /* v284: no recrear la casilla de la clave mientras se escribe. */
    if (document.activeElement?.id === 'gemini-key-input'
        || Date.now() - geminiKeyTapAt < 2000) {
      pendingExternalRedraw = true;
      return;
    }
    if (!sheetOpen || !document.getElementById('sheet-backdrop')) {
      console.warn('[modal lifecycle] ignored Ajustes redraw without an active sheet');
      console.trace('[modal lifecycle] redraw request caller');
      return;
    }
    drawSheet();
  };
  window._closeCustomSheet = () => {
    if (!sheetOpen) return;
    restoreThemePreview();
    sheetOpen = false;
    window.__customSheetOpen = false;
    console.debug('[modal lifecycle] Ajustes invalidated', {
      lifecycleId: sheetLifecycleId,
      rootChildren: root?.children.length || 0,
      sheetBackdrops: root?.querySelectorAll('#sheet-backdrop').length || 0
    });
  };

  function updateAppearanceSheetStatusBadge() {
    const badge = document.getElementById('sheet-appearance-status-badge');
    if (!badge || !document.getElementById('sheet-backdrop')) return;
    if (!cloudState.user) {
      badge.className = 'pill-badge';
      badge.style.cssText = 'font-size:0.68rem;background:var(--bg-subtle);color:var(--text-muted);border:1px solid var(--border)';
      badge.textContent = 'Solo local · Invitado';
      badge.removeAttribute('title');
      return;
    }
    const isPending = Boolean(appearanceCloudTimer || appearanceCloudInFlight || hasPendingAppearanceSync(cloudState.user.uid));
    badge.removeAttribute('title');
    if (isPending) {
      badge.className = 'pill-badge badge-violet';
      badge.style.cssText = 'font-size:0.68rem';
      badge.textContent = 'Sincronizando ajustes...';
    } else {
      badge.className = 'pill-badge badge-emerald';
      badge.style.cssText = 'font-size:0.68rem';
      badge.textContent = 'Sincronizado con Google';
    }
  }
  window.updateAppearanceSheetStatusBadge = updateAppearanceSheetStatusBadge;
}

// =========================================================
// JSON EXPORT & IMPORT
// =========================================================
/* Lote C: backup por sección/nivel/alcance. Solo se exporta el detalle
   que esta cuenta realmente tiene: una sección en «solo total» o «no
   compartir» se omite (exportar la vista filtrada como si fuera el
   detalle corrompería una restauración posterior) y queda anotada en
   scope.omittedSections. Al importar, las secciones ausentes u
   omitidas no se tocan ni se borran, y las de solo-ver se saltan. */
const BACKUP_SECTIONS = [
  { key: 'finance', label: 'Sueldo y Presupuesto', tabs: ['salary', 'budget'] },
  { key: 'payslips', label: 'Nóminas', tabs: ['payslips'] },
  { key: 'debts', label: 'Deudas', tabs: ['debts'] },
  { key: 'savings', label: 'Ahorros', tabs: ['savings'] },
  { key: 'calendar', label: 'Calendario', tabs: ['calendar'] },
  { key: 'supermarkets', label: 'Supermercados', tabs: ['supermarkets'] }
];
function backupSectionHasDetail(section) {
  // Sin hogar compartido en pantalla (propio/invitado/titular): detalle.
  if (!cloudState.householdCode || isOwnDataView()) return true;
  if (cloudState.householdOwnerUid && cloudState.user
      && cloudState.householdOwnerUid === cloudState.user.uid) return true;
  if (typeof isHouseholdOwnerKnown === 'function' && isHouseholdOwnerKnown()) return true;
  const lv = getEffectiveShareLevels();
  return section.tabs.every(t => lv[t] === 'detail');
}
function backupSectionWritable(sectionKey) {
  const section = BACKUP_SECTIONS.find(x => x.key === sectionKey);
  if (!section || !backupSectionHasDetail(section)) return false;
  const roKey = sectionKey;
  return !(typeof isCurrentSectionReadOnly === 'function' && isCurrentSectionReadOnly(roKey));
}
function buildBackupPayload() {
  const included = [], omitted = [];
  const has = key => {
    const section = BACKUP_SECTIONS.find(x => x.key === key);
    const ok = section && backupSectionHasDetail(section);
    (ok ? included : omitted).push(key);
    return ok;
  };
  const payload = {
    app: 'Finanzas Personales',
    version: 6,
    exportedAt: new Date().toISOString(),
    mode: cloudState.user ? 'google' : 'guest',
    scope: {
      view: isOwnDataView() ? 'own' : 'shared',
      household: Boolean(getMembershipHouseholdCode()),
      levels: getEffectiveShareLevels(),
      role: cloudState.householdRole || 'viewer'
    },
    taxRules: clone(taxRules),
    uiPrefs: clone(uiPrefs),
    customization: { ...clone(customization), geminiApiKey: '' }
  };
  if (has('finance')) {
    payload.financeState = clone(financeState);
    payload.baseState = (() => {
      try { return JSON.parse(localStorage.getItem(KEYS.BASE) || 'null'); } catch (_) { return null; }
    })();
    payload.salaryProfiles = typeof getSalaryProfilesList === 'function'
      ? clone(getSalaryProfilesList()) : [];
    payload.simulatorState = clone(simulatorState);
  }
  if (has('payslips')) {
    payload.payslips = clone(payslips);
    payload.payslipBreakdowns = clone(payslipBreakdowns);
    payload.aiAuditReport = aiAuditState.report ? clone(aiAuditState.report) : null;
  }
  if (has('debts')) payload.debts = clone(debts);
  if (has('savings')) payload.savingsGoals = clone(savingsGoals);
  if (has('calendar')) payload.calendarState = clone(calendarState);
  if (has('supermarkets')) payload.supermarketsState = clone(supermarketsState);
  if (cloudState.user && typeof collectAccountSections === 'function') {
    try { payload.accountSections = collectAccountSections(cloudState.user.uid); } catch (_) {}
  }
  // v251: plantillas y estado v123 explícitos SIEMPRE (también como
  // invitado, donde no hay accountSections): antes solo viajaban con
  // cuenta y una copia de invitado los perdía al cambiar de móvil.
  try {
    const tplRaw = localStorage.getItem('economia-budget-templates-v125');
    payload.budgetTemplates = tplRaw ? JSON.parse(tplRaw) : [];
  } catch (_) { payload.budgetTemplates = []; }
  payload.v123State = {
    backupLast: (() => { try { return localStorage.getItem('v123_backup_last') || ''; } catch (_) { return ''; } })(),
    backupSnooze: (() => { try { return localStorage.getItem('v123_backup_snooze') || ''; } catch (_) { return ''; } })(),
    firstSeen: (() => { try { return localStorage.getItem('v123_first_seen') || ''; } catch (_) { return ''; } })()
  };
  try {
    const cityRaw = localStorage.getItem('economia-weather-city-v251');
    payload.weatherCity = cityRaw ? JSON.parse(cityRaw) : null;
  } catch (_) { payload.weatherCity = null; }
  payload.scope.includedSections = included;
  payload.scope.omittedSections = omitted;
  return payload;
}

/* v253: instantánea de seguridad local (una ranura) antes de
   acciones masivas. Reutiliza el payload de copia v6, sin clave
   Gemini, y solo vive en este dispositivo. Restaurarla pasa por la
   misma validación/alcance que importar una copia. */
const SAFETY_SNAPSHOT_KEY = 'economia-safety-snapshot-v253';
let restoringSafetySnapshot = false;
function readSafetySnapshot() {
  try {
    const snap = JSON.parse(localStorage.getItem(SAFETY_SNAPSHOT_KEY) || 'null');
    return snap && snap.payload && typeof snap.payload === 'object' ? snap : null;
  } catch (_) { return null; }
}
function saveSafetySnapshot(label) {
  if (restoringSafetySnapshot) return false;
  try {
    const snap = {
      at: new Date().toISOString(),
      label: String(label || 'antes de una acción masiva').slice(0, 120),
      scope: typeof getUiScopeKey === 'function' ? getUiScopeKey() : '',
      payload: buildBackupPayload()
    };
    localStorage.setItem(SAFETY_SNAPSHOT_KEY, JSON.stringify(snap));
    return true;
  } catch (_) {
    return false;
  }
}
async function restoreSafetySnapshot() {
  const snap = readSafetySnapshot();
  if (!snap) { showToast('No hay instantánea de seguridad guardada'); return false; }
  const validation = validateAndSummarizeBackup(JSON.stringify(snap.payload));
  if (!validation.ok) {
    showToast(validation.error || 'La instantánea guardada no es válida');
    return false;
  }
  validation.scopeAtPreview = typeof getUiScopeKey === 'function' ? getUiScopeKey() : '';
  restoringSafetySnapshot = true;
  try {
    const ok = await applyValidatedBackup(validation);
    if (ok) showToast('Instantánea de seguridad restaurada');
    return ok;
  } finally {
    restoringSafetySnapshot = false;
  }
}

function exportBackupJson() {
  const payload = buildBackupPayload();
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `finanzas_backup_${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  const omitted = payload.scope?.omittedSections || [];
  showToast(omitted.length
    ? `Copia exportada sin el detalle de: ${omitted.map(k => BACKUP_SECTIONS.find(x => x.key === k)?.label || k).join(', ')} (solo total/no compartido en tu acceso).`
    : 'Copia de seguridad exportada');
}

function validateAndSummarizeBackup(rawText) {
  let parsed = null;
  try {
    parsed = JSON.parse(String(rawText || ''));
  } catch (_) {
    return { ok: false, error: 'El archivo no tiene formato JSON válido.' };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'El archivo JSON debe contener un objeto de copia de seguridad.' };
  }

  const isLegacyRootFinance = Boolean(
    Array.isArray(parsed.earnings) &&
    Array.isArray(parsed.categories)
  );
  const hasFinance = (parsed.financeState && typeof parsed.financeState === 'object' && !Array.isArray(parsed.financeState)) || isLegacyRootFinance;
  const hasBase = parsed.baseState && typeof parsed.baseState === 'object' && !Array.isArray(parsed.baseState);
  const hasDebts = Array.isArray(parsed.debts);
  const hasSavings = Array.isArray(parsed.savingsGoals);
  const hasPayslips = Array.isArray(parsed.payslips);
  const hasSimulator = Boolean(parsed.simulatorState && typeof parsed.simulatorState === 'object' && !Array.isArray(parsed.simulatorState));
  const hasCalendar = Boolean(parsed.calendarState && typeof parsed.calendarState === 'object' && !Array.isArray(parsed.calendarState));
  const hasSupermarkets = Boolean(parsed.supermarketsState && typeof parsed.supermarketsState === 'object' && !Array.isArray(parsed.supermarketsState));
  const hasTaxRules = Boolean(parsed.taxRules && typeof parsed.taxRules === 'object' && !Array.isArray(parsed.taxRules) && sanitizeIrpfTaxRules(parsed.taxRules));
  const hasCustomization = Boolean(parsed.customization && typeof parsed.customization === 'object' && !Array.isArray(parsed.customization));
  const hasUiPrefs = Boolean(parsed.uiPrefs && typeof parsed.uiPrefs === 'object' && !Array.isArray(parsed.uiPrefs));
  // v251: plantillas/v123 explícitos o dentro de accountSections.
  const accountTemplates = (() => {
    try { return JSON.parse(parsed.accountSections?.templates || 'null'); } catch (_) { return null; }
  })();
  const rawTemplates = Array.isArray(parsed.budgetTemplates) ? parsed.budgetTemplates
    : (Array.isArray(accountTemplates) ? accountTemplates : null);
  const hasTemplates = Array.isArray(rawTemplates);
  const accountV123 = (() => {
    try { return JSON.parse(parsed.accountSections?.backupReminder || 'null'); } catch (_) { return null; }
  })();
  const rawV123 = (parsed.v123State && typeof parsed.v123State === 'object' && !Array.isArray(parsed.v123State))
    ? parsed.v123State
    : (accountV123 && typeof accountV123 === 'object'
      ? { backupLast: accountV123.last || '', backupSnooze: accountV123.snooze || '', firstSeen: accountV123.first || '' }
      : null);
  const hasV123 = Boolean(rawV123);
  const hasWeatherCity = Boolean(parsed.weatherCity && typeof parsed.weatherCity === 'object'
    && Number.isFinite(Number(parsed.weatherCity.latitude))
    && Number.isFinite(Number(parsed.weatherCity.longitude)));

  // Reject malformed array fields
  const arrayFields = ['debts', 'savingsGoals', 'payslips'];
  for (const f of arrayFields) {
    if (parsed[f] !== undefined && !Array.isArray(parsed[f])) {
      return { ok: false, error: `El campo «${f}» del archivo está dañado o no tiene el formato esperado.` };
    }
  }
  if (parsed.financeState !== undefined && (typeof parsed.financeState !== 'object' || parsed.financeState === null || Array.isArray(parsed.financeState))) {
    return { ok: false, error: 'Los datos de sueldo y presupuesto del archivo no son válidos.' };
  }
  if (parsed.calendarState !== undefined && (typeof parsed.calendarState !== 'object' || parsed.calendarState === null || Array.isArray(parsed.calendarState))) {
    return { ok: false, error: 'Los datos del calendario del archivo no tienen el formato esperado.' };
  }
  if (parsed.supermarketsState !== undefined && (typeof parsed.supermarketsState !== 'object' || parsed.supermarketsState === null || Array.isArray(parsed.supermarketsState))) {
    return { ok: false, error: 'Los datos de supermercados del archivo no tienen el formato esperado.' };
  }

  const knownCount = [
    hasFinance, hasDebts, hasSavings, hasPayslips,
    hasSimulator, hasCalendar, hasSupermarkets, hasTaxRules, hasCustomization, hasUiPrefs,
    hasTemplates, hasV123, hasWeatherCity
  ].filter(Boolean).length;
  const hasKnownAppHeader = parsed.app === 'Finanzas Personales';

  if ((!hasKnownAppHeader && knownCount === 0) || knownCount === 0) {
    return { ok: false, error: 'El archivo no corresponde a una copia de seguridad válida de Finanzas Personales.' };
  }

  const normalizedFinance = hasFinance
    ? normalizeFinanceState(parsed.financeState || parsed)
    : null;
  const normalizedDebts = hasDebts ? parsed.debts.map(normalizeDebt) : null;
  const normalizedSavings = hasSavings ? parsed.savingsGoals.map(normalizeSavingsGoal) : null;
  const normalizedPayslips = hasPayslips ? parsed.payslips.filter(p => p && typeof p === 'object') : null;
  const normalizedSimulator = hasSimulator ? normalizeSimulatorState(parsed.simulatorState) : null;
  const normalizedCalendar = hasCalendar ? normalizeCalendarState(parsed.calendarState) : null;
  const normalizedSupermarkets = hasSupermarkets ? normalizeSupermarketsState(parsed.supermarketsState) : null;
  const normalizedTaxRules = hasTaxRules ? sanitizeIrpfTaxRules(parsed.taxRules) : null;

  let exportedAtLabel = '';
  if (parsed.exportedAt) {
    const dt = new Date(parsed.exportedAt);
    if (!Number.isNaN(dt.getTime())) {
      exportedAtLabel = dt.toLocaleString('es-ES', { dateStyle: 'medium', timeStyle: 'short' });
    }
  }

  const summaryRows = [];
  if (normalizedFinance) {
    const sm = computeSalaryMetrics(normalizedFinance);
    const earningCount = Array.isArray(normalizedFinance.earnings) ? normalizedFinance.earnings.length : 0;
    const dedCount = Array.isArray(normalizedFinance.deductions) ? normalizedFinance.deductions.length : 0;
    summaryRows.push({
      label: 'Sueldo',
      value: `Neto ${formatEuro(sm.activeSyncedIncome)} · ${earningCount} devengo${earningCount === 1 ? '' : 's'}, ${dedCount} deducción${dedCount === 1 ? '' : 'es'}`
    });
    const catCount = Array.isArray(normalizedFinance.categories) ? normalizedFinance.categories.length : 0;
    const monthCount = Array.isArray(normalizedFinance.months) ? normalizedFinance.months.length : 0;
    summaryRows.push({
      label: 'Presupuesto',
      value: `${catCount} categoría${catCount === 1 ? '' : 's'} · ${monthCount} mes${monthCount === 1 ? '' : 'es'}`
    });
  }
  if (normalizedDebts) {
    const pendingSum = normalizedDebts.reduce((s, d) => s + (Number(d.remainingAmount) || 0), 0);
    summaryRows.push({
      label: 'Deudas',
      value: `${normalizedDebts.length} deuda${normalizedDebts.length === 1 ? '' : 's'} (${formatEuro(pendingSum)} pendiente)`
    });
  }
  if (normalizedSavings) {
    const savedSum = normalizedSavings.reduce((s, g) => s + (Number(g.currentAmount) || 0), 0);
    summaryRows.push({
      label: 'Objetivos de ahorro',
      value: `${normalizedSavings.length} meta${normalizedSavings.length === 1 ? '' : 's'} (${formatEuro(savedSum)} ahorrado)`
    });
  }
  if (hasTemplates && rawTemplates.length) {
    summaryRows.push({
      label: 'Plantillas de Presupuesto',
      value: `${rawTemplates.length} plantilla${rawTemplates.length === 1 ? '' : 's'}`
    });
  }
  if (normalizedCalendar) {
    const markedDaysCount = Object.keys(normalizedCalendar.days || {}).length;
    const tagCount = Array.isArray(normalizedCalendar.tags) ? normalizedCalendar.tags.length : 0;
    summaryRows.push({
      label: 'Calendario',
      value: `${markedDaysCount} día${markedDaysCount === 1 ? '' : 's'} marcado${markedDaysCount === 1 ? '' : 's'} · ${tagCount} etiqueta${tagCount === 1 ? '' : 's'}`
    });
  }
  if (normalizedSupermarkets) {
    summaryRows.push({
      label: 'Supermercados',
      value: `${normalizedSupermarkets.tickets.length} ticket${normalizedSupermarkets.tickets.length === 1 ? '' : 's'} guardado${normalizedSupermarkets.tickets.length === 1 ? '' : 's'}`
    });
  }
  if (normalizedPayslips || normalizedSimulator) {
    const extraParts = [];
    if (normalizedPayslips) extraParts.push(`${normalizedPayslips.length} nómina${normalizedPayslips.length === 1 ? '' : 's'}`);
    if (normalizedSimulator) extraParts.push('Simulador de sueldo');
    summaryRows.push({
      label: 'Nóminas y simulador',
      value: extraParts.join(' · ')
    });
  }
  if (hasCustomization || hasUiPrefs || normalizedTaxRules) {
    const cfgParts = [];
    if (hasCustomization) cfgParts.push('Apariencia');
    if (hasUiPrefs) cfgParts.push('Pestañas y vistas');
    if (normalizedTaxRules) cfgParts.push(`IRPF ${normalizedTaxRules.taxYear}`);
    summaryRows.push({
      label: 'Configuración',
      value: cfgParts.join(' · ')
    });
  }

  // Lote C: qué secciones trae el archivo, cuáles se omiten por
  // solo-ver/solo-total en este alcance y si el alcance difiere.
  const presentSections = [];
  if (normalizedFinance) presentSections.push('finance');
  if (normalizedPayslips) presentSections.push('payslips');
  if (normalizedDebts) presentSections.push('debts');
  if (normalizedSavings) presentSections.push('savings');
  if (normalizedCalendar) presentSections.push('calendar');
  if (normalizedSupermarkets) presentSections.push('supermarkets');
  const skippedSections = presentSections.filter(k => !backupSectionWritable(k));
  const absentSections = BACKUP_SECTIONS.map(x => x.key)
    .filter(k => !presentSections.includes(k));
  const fileScope = parsed.scope && typeof parsed.scope === 'object' ? parsed.scope : null;
  const scopeMismatch = Boolean(fileScope && (
    (fileScope.view === 'own') !== isOwnDataView()
    || Boolean(fileScope.household) !== Boolean(getMembershipHouseholdCode())));
  return {
    ok: true,
    parsed,
    presentSections,
    skippedSections,
    absentSections,
    scopeMismatch,
    fileScope,
    exportedAtLabel,
    summaryRows,
    normalizedFinance,
    normalizedDebts,
    normalizedSavings,
    normalizedPayslips,
    normalizedSimulator,
    normalizedCalendar,
    normalizedSupermarkets,
    normalizedTaxRules,
    hasBase,
    hasCustomization,
    hasUiPrefs,
    rawTemplates: hasTemplates ? rawTemplates : null,
    rawV123: hasV123 ? rawV123 : null,
    hasWeatherCity
  };
}

async function applyValidatedBackup(v) {
  if (!v || !v.ok) return false;
  const parsed = v.parsed;
  const isCloud = Boolean(cloudState.user);
  // Revalidar al aplicar: si el alcance cambió desde la vista previa,
  // no restaurar sobre datos que ya no son los que se mostraron.
  if (v.scopeAtPreview && typeof getUiScopeKey === 'function'
      && getUiScopeKey() !== v.scopeAtPreview) {
    showToast('Cambió el acceso compartido desde la vista previa; volvé a importar la copia.');
    return false;
  }
  const writable = key => backupSectionWritable(key);
  const skippedNow = (v.presentSections || []).filter(k => !writable(k));
  if (!restoringSafetySnapshot) saveSafetySnapshot('antes de importar una copia de seguridad');

  if (v.normalizedFinance && writable('finance')) {
    commitPendingTypingSnapshot();
    pushUndoSnapshot(financeState);
    financeState = clone(v.normalizedFinance);
    saveFinanceState(true);
    updateUndoButton();
  }

  if (v.hasBase && writable('finance')) {
    try {
      const normBase = normalizeFinanceState(clone(parsed.baseState));
      localStorage.setItem(KEYS.BASE, JSON.stringify(normBase));
      if (isCloud) saveConfigToCloud('base', normBase);
    } catch (_) {}
  }

  if (v.normalizedPayslips && writable('payslips')) {
    const nextPayslips = clone(v.normalizedPayslips);
    const nextIds = new Set(nextPayslips.map(p => String(p.id || '')));
    const removedIds = payslips.map(p => String(p.id || '')).filter(id => id && !nextIds.has(id));
    payslips = nextPayslips;
    savePayslips();
    if (isCloud) {
      removedIds.forEach(id => deletePayslipFromCloud(id));
      payslips.forEach(p => savePayslipToCloud(p));
    }
  }

  if (writable('payslips') && parsed.payslipBreakdowns && typeof parsed.payslipBreakdowns === 'object' && !Array.isArray(parsed.payslipBreakdowns)) {
    payslipBreakdowns = clone(parsed.payslipBreakdowns);
    savePayslipBreakdowns();
    if (isCloud && typeof flushPendingCollectionOps === 'function') {
      flushPendingCollectionOps('payslips', cloudState.householdCode, cloudState.sharedSections);
    }
  }

  if (writable('payslips') && parsed.aiAuditReport !== undefined) {
    aiAuditState = {
      status: parsed.aiAuditReport ? 'done' : 'idle',
      error: '',
      report: parsed.aiAuditReport ? clone(parsed.aiAuditReport) : null
    };
    saveAiAuditReport(aiAuditState.report);
  }

  if (v.normalizedDebts && writable('debts')) {
    const nextDebts = clone(v.normalizedDebts);
    const nextIds = new Set(nextDebts.map(d => d.id));
    const removedIds = debts.map(d => d.id).filter(id => id && !nextIds.has(id));
    debts = nextDebts;
    saveDebts();
    if (isCloud) {
      removedIds.forEach(id => deleteDebtFromCloud(id));
      debts.forEach(d => saveDebtToCloud(d));
    }
  }

  if (v.normalizedSavings && writable('savings')) {
    const nextSavings = clone(v.normalizedSavings);
    const nextIds = new Set(nextSavings.map(g => g.id));
    const removedIds = savingsGoals.map(g => g.id).filter(id => id && !nextIds.has(id));
    savingsGoals = nextSavings;
    saveSavingsGoals();
    if (isCloud) {
      removedIds.forEach(id => deleteSavingsGoalFromCloud(id));
      savingsGoals.forEach(g => saveSavingsGoalToCloud(g));
    }
  }

  if (v.normalizedSimulator && writable('finance')) {
    simulatorState = clone(v.normalizedSimulator);
    saveSimulatorState();
  }

  if (v.normalizedCalendar && writable('calendar')) {
    calendarState = clone(v.normalizedCalendar);
    saveCalendarState(true);
  }

  if (v.normalizedSupermarkets && writable('supermarkets')) {
    supermarketsState = clone(v.normalizedSupermarkets);
    saveSupermarketsState(true);
  }

  // Lote C: perfiles ausentes en el archivo = no tocar los actuales
  // (antes una copia parcial los borraba). Solo si finance se restauró.
  if (writable('finance') && v.normalizedFinance
      && typeof saveSalaryProfilesLocal === 'function' && typeof normalizeSalaryProfile === 'function'
      && Array.isArray(parsed.salaryProfiles) && parsed.salaryProfiles.length > 0) {
    salaryProfiles = parsed.salaryProfiles.map((p, i) => normalizeSalaryProfile(p, i)).filter(Boolean);
    activeSalaryProfileId = null;
    ensureSalaryProfilesInitialized();
    syncPrimarySalaryProfileFromFinanceState(true);
  }

  if (v.normalizedTaxRules) {
    taxRules = clone(v.normalizedTaxRules);
    saveTaxRules();
  }

  if (v.hasCustomization) {
    const keepKey = customization.geminiApiKey;
    const incomingCustom = clone(parsed.customization);
    customization = {
      ...defaultCustomization(),
      ...incomingCustom,
      geminiApiKey: incomingCustom.geminiApiKey || keepKey
    };
    if (!PALETTES[customization.palette]) customization.palette = 'INDIGO_EMERALD';
    saveCustomization();
    applyCustomizationStyles();
  }

  if (v.hasUiPrefs) {
    uiPrefs = { ...defaultUiPrefs(), ...clone(parsed.uiPrefs) };
    saveUiPrefs();
  }
  if (parsed.accountSections && typeof parsed.accountSections === 'object'
      && cloudState.user && typeof applyAccountSection === 'function') {
    Object.entries(parsed.accountSections).forEach(([sec, json]) => {
      if (sec !== 'salaryProfiles') applyAccountSection(sec, String(json ?? ''), cloudState.user.uid);
    });
    if (typeof scheduleAccountDataSync === 'function') scheduleAccountDataSync();
  }
  // v251: plantillas y v123 explícitos se restauran también como
  // invitado (saneados; si el archivo no los trae, no se toca nada).
  if (Array.isArray(v.rawTemplates)) {
    try {
      const clean = v.rawTemplates.slice(0, 20).filter(t => t && typeof t === 'object'
        && Array.isArray(t.items) && t.items.length);
      localStorage.setItem('economia-budget-templates-v125', JSON.stringify(clean));
    } catch (_) {}
    if (typeof scheduleAccountDataSync === 'function') scheduleAccountDataSync('templates');
  }
  if (v.rawV123 && typeof v.rawV123 === 'object') {
    try {
      const setOrRemove = (k, val) => {
        const s = String(val || '').slice(0, 32);
        if (/^\d+$/.test(s)) localStorage.setItem(k, s); else localStorage.removeItem(k);
      };
      setOrRemove('v123_backup_last', v.rawV123.backupLast);
      setOrRemove('v123_backup_snooze', v.rawV123.backupSnooze);
      setOrRemove('v123_first_seen', v.rawV123.firstSeen);
    } catch (_) {}
    if (typeof scheduleAccountDataSync === 'function') scheduleAccountDataSync('backupReminder');
  }
  if (v.hasWeatherCity) {
    try {
      localStorage.setItem('economia-weather-city-v251', JSON.stringify({
        name: String(parsed.weatherCity.name || 'Ciudad').slice(0, 60),
        latitude: Math.max(-90, Math.min(90, Number(parsed.weatherCity.latitude))),
        longitude: Math.max(-180, Math.min(180, Number(parsed.weatherCity.longitude))),
        timezone: String(parsed.weatherCity.timezone || 'Europe/Madrid').slice(0, 60)
      }));
      window.dispatchEvent(new CustomEvent('economia-weather-city'));
    } catch (_) {}
    if (typeof scheduleAccountDataSync === 'function') scheduleAccountDataSync('uiSession');
  }

  closeModal();
  applyPrivacyModeUi();
  applyTabVisibility();
  switchTab(uiPrefs.activeTab);
  renderAuthAndSyncUI();
  showToast(skippedNow.length
    ? `Copia restaurada. Se omitió por solo-ver/solo-total: ${skippedNow.map(k => BACKUP_SECTIONS.find(x => x.key === k)?.label || k).join(', ')}.`
    : 'Copia de seguridad restaurada correctamente');
  return true;
}

function openBackupImportPreviewModal(v) {
  v.scopeAtPreview = typeof getUiScopeKey === 'function' ? getUiScopeKey() : '';
  const root = document.getElementById('modal-root');
  const targetText = cloudState.user
    ? `Tu sesión con Google (${esc(cloudState.user.email || 'cuenta actual')}${cloudState.householdCode ? ' · hogar compartido' : (getMembershipHouseholdCode() ? ' · datos propios, hogar oculto' : '')}) y la nube se actualizarán con estos datos.`
    : 'Los datos locales de tu sesión como invitado serán reemplazados por esta copia.';

  root.innerHTML = `
    <div class="modal-backdrop" id="backup-preview-backdrop">
      <div class="modal-card" role="dialog" aria-modal="true" style="max-width:480px">
        <div class="modal-title">Restaurar copia de seguridad</div>
        ${v.exportedAtLabel ? `<div style="font-size:0.78rem;color:var(--text-muted);margin-top:-0.35rem">Exportada el ${esc(v.exportedAtLabel)}</div>` : ''}
        <div style="font-size:0.84rem;color:var(--text-main);font-weight:600">Contenido detectado en el archivo:</div>
        <div class="backup-summary-list">
          ${v.summaryRows.map(r => `
            <div class="backup-summary-row">
              <span class="backup-summary-k">${esc(r.label)}</span>
              <span class="backup-summary-v tabular">${esc(r.value)}</span>
            </div>
          `).join('')}
        </div>
        <div class="backup-warn-box">${targetText}</div>
        ${v.scopeMismatch ? '<div class="backup-warn-box">⚠️ Esta copia se exportó desde otro alcance (vista Propio/Compartido u hogar distinto al actual). Revisá que querés restaurarla acá.</div>' : ''}
        ${(v.skippedSections || []).length ? `<div class="backup-warn-box">Se omitirá por solo-ver/solo-total en tu acceso: ${v.skippedSections.map(k => esc(BACKUP_SECTIONS.find(x => x.key === k)?.label || k)).join(', ')}. Esas secciones no se modifican ni se borran.</div>` : ''}
        ${(v.absentSections || []).length ? `<div class="backup-warn-box">La copia no trae: ${v.absentSections.map(k => esc(BACKUP_SECTIONS.find(x => x.key === k)?.label || k)).join(', ')}. Lo que tenés en esas secciones se conserva, no se borra.</div>` : ''}
        <div class="modal-actions">
          <button class="btn" id="backup-preview-cancel" type="button">Cancelar</button>
          <button class="btn btn-primary" id="backup-preview-confirm" type="button">Sí, restaurar copia</button>
        </div>
      </div>
    </div>
  `;

  document.getElementById('backup-preview-cancel').onclick = closeModal;
  document.getElementById('backup-preview-backdrop').onclick = e => {
    if (e.target.id === 'backup-preview-backdrop') closeModal();
  };
  document.getElementById('backup-preview-confirm').onclick = () => {
    applyValidatedBackup(v);
  };
}

function importBackupJson(file) {
  if (!file) return;
  const reader = new FileReader();
  reader.onerror = () => {
    showToast('No se pudo leer el archivo seleccionado');
  };
  reader.onload = () => {
    const validation = validateAndSummarizeBackup(String(reader.result || ''));
    if (!validation.ok) {
      showToast(validation.error || 'El archivo JSON no es válido');
      return;
    }
    openBackupImportPreviewModal(validation);
  };
  reader.readAsText(file);
}

