package com.example

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Logout
import androidx.compose.material.icons.automirrored.filled.Undo
import androidx.compose.material.icons.filled.AccountBalanceWallet
import androidx.compose.material.icons.filled.BookmarkAdd
import androidx.compose.material.icons.filled.BookmarkAdded
import androidx.compose.material.icons.filled.CloudDone
import androidx.compose.material.icons.filled.CloudSync
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material.icons.filled.Palette
import androidx.compose.material.icons.filled.ReceiptLong
import androidx.compose.material.icons.filled.RestartAlt
import androidx.compose.material.icons.filled.TableChart
import androidx.compose.material.icons.outlined.AccountBalanceWallet
import androidx.compose.material.icons.outlined.ReceiptLong
import androidx.compose.material.icons.outlined.TableChart
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationRail
import androidx.compose.material3.NavigationRailItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.credentials.CredentialManager
import androidx.lifecycle.ViewModelProvider.AndroidViewModelFactory.Companion.APPLICATION_KEY
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import com.example.data.CustomizationRepository
import com.example.data.FinanceRepository
import com.example.data.IrpfLegislationRepository
import com.example.data.PayslipAnalyzer
import com.example.data.PayslipRepository
import com.example.model.AppCustomization
import com.example.model.BackgroundMode
import com.example.model.MainTab
import com.example.ui.AppBrandLogo
import com.example.ui.AuthScreen
import com.example.ui.BudgetTab
import com.example.ui.CustomizationBackgroundLayer
import com.example.ui.CustomizationSheet
import com.example.ui.FinanzasViewModel
import com.example.ui.PayslipsTab
import com.example.ui.PayslipsViewModel
import com.example.ui.SalaryTab
import com.example.ui.UiState
import com.example.ui.components.ConfirmActionDialog
import com.example.ui.signOut
import com.example.ui.theme.FinanzasAppTheme
import com.example.ui.theme.FinanzasTheme
import com.example.util.configureAppCheck
import com.google.firebase.Firebase
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.auth.FirebaseUser
import com.google.firebase.auth.auth
import com.google.firebase.firestore.FirebaseFirestore
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.launch

internal fun FirebaseAuth.authStateFlow(): Flow<FirebaseUser?> = callbackFlow {
    val listener = FirebaseAuth.AuthStateListener { auth ->
        trySend(auth.currentUser)
    }
    addAuthStateListener(listener)
    awaitClose { removeAuthStateListener(listener) }
}

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        configureAppCheck(this, intent)
        enableEdgeToEdge()
        setContent {
            val customizationRepo = remember(applicationContext) {
                CustomizationRepository(applicationContext)
            }
            val customization by customizationRepo.customization.collectAsStateWithLifecycle()

            FinanzasAppTheme(customization = customization) {
                AppContent(
                    customizationRepo = customizationRepo,
                    customization = customization
                )
            }
        }
    }
}

@Composable
fun AppContent(
    auth: FirebaseAuth = Firebase.auth,
    customizationRepo: CustomizationRepository? = null,
    customization: AppCustomization = AppCustomization()
) {
    val context = LocalContext.current
    val sessionManager = remember(context) { com.example.data.SessionManager(context) }
    var currentUser by remember { mutableStateOf(auth.currentUser) }

    DisposableEffect(auth) {
        val listener = FirebaseAuth.AuthStateListener { firebaseAuth ->
            val u = firebaseAuth.currentUser
            if (u != null) {
                sessionManager.recordSignIn(u.uid, u.email, u.displayName)
                currentUser = u
            } else if (sessionManager.wasManuallySignedOut) {
                currentUser = null
            }
        }
        auth.addAuthStateListener(listener)
        onDispose {
            auth.removeAuthStateListener(listener)
        }
    }

    val user = currentUser

    if (user == null) {
        AuthScreen(
            onAuthSuccess = {
                val active = auth.currentUser
                if (active != null) {
                    sessionManager.recordSignIn(active.uid, active.email, active.displayName)
                }
                currentUser = active
            },
            customization = customization
        )
    } else {
        key(user.uid) {
            AuthenticatedFinanzasRoot(
                currentUserId = user.uid,
                userEmail = user.email,
                customizationRepo = customizationRepo,
                customization = customization,
                onSignOutRequested = {
                    sessionManager.recordManualSignOut()
                    currentUser = null
                }
            )
        }
    }
}

@Composable
private fun AuthenticatedFinanzasRoot(
    currentUserId: String,
    userEmail: String?,
    customizationRepo: CustomizationRepository?,
    customization: AppCustomization,
    onSignOutRequested: () -> Unit
) {
    val viewModel: FinanzasViewModel = viewModel(
        key = currentUserId,
        factory = viewModelFactory {
            initializer {
                val app = checkNotNull(this[APPLICATION_KEY]) {
                    "APPLICATION_KEY missing from CreationExtras"
                }
                val databaseId = app.getString(R.string.firestore_database_id)
                val db = FirebaseFirestore.getInstance(databaseId)
                FinanzasViewModel(
                    repository = FinanceRepository(db),
                    currentUserId = currentUserId
                )
            }
        }
    )

    val payslipsViewModel: PayslipsViewModel = viewModel(
        key = "payslips_$currentUserId",
        factory = viewModelFactory {
            initializer {
                val app = checkNotNull(this[APPLICATION_KEY]) {
                    "APPLICATION_KEY missing from CreationExtras"
                }
                val databaseId = app.getString(R.string.firestore_database_id)
                val db = FirebaseFirestore.getInstance(databaseId)
                PayslipsViewModel(
                    repository = PayslipRepository(db),
                    analyzer = PayslipAnalyzer(app),
                    legislationRepository = IrpfLegislationRepository(app),
                    currentUserId = currentUserId
                )
            }
        }
    )

    FinanzasMainScaffold(
        viewModel = viewModel,
        payslipsViewModel = payslipsViewModel,
        userEmail = userEmail,
        customizationRepo = customizationRepo,
        customization = customization,
        onSignOutRequested = onSignOutRequested
    )
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun FinanzasMainScaffold(
    viewModel: FinanzasViewModel,
    payslipsViewModel: PayslipsViewModel,
    userEmail: String?,
    customizationRepo: CustomizationRepository?,
    customization: AppCustomization,
    onSignOutRequested: () -> Unit
) {
    val uiState by viewModel.uiState.collectAsStateWithLifecycle()
    val payslipsUiData by payslipsViewModel.uiState.collectAsStateWithLifecycle()
    val snackbarHostState = remember { SnackbarHostState() }
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val credentialManager = remember(context) { CredentialManager.create(context) }
    val ext = FinanzasTheme.colors
    val activeCustomizationRepo = customizationRepo ?: remember(context) {
        CustomizationRepository(context)
    }

    var menuExpanded by remember { mutableStateOf(false) }
    var showCustomizationSheet by remember { mutableStateOf(false) }
    var pendingMenuConfirmation by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(viewModel, payslipsViewModel) {
        viewModel.events.collect { message ->
            snackbarHostState.currentSnackbarData?.dismiss()
            snackbarHostState.showSnackbar(message)
        }
    }

    LaunchedEffect(payslipsViewModel) {
        payslipsViewModel.events.collect { message ->
            snackbarHostState.currentSnackbarData?.dismiss()
            snackbarHostState.showSnackbar(message)
        }
    }

    if (pendingMenuConfirmation == "load_base") {
        ConfirmActionDialog(
            title = "¿Cargar tu base guardada?",
            message = "Se reemplazarán los datos actuales de sueldo y presupuesto por la base que guardaste en la nube. Podrás revertirlo después con Deshacer.",
            confirmLabel = "Cargar base",
            isDestructive = false,
            onConfirm = {
                viewModel.loadBase()
                pendingMenuConfirmation = null
            },
            onDismiss = { pendingMenuConfirmation = null }
        )
    } else if (pendingMenuConfirmation == "restore_originals") {
        ConfirmActionDialog(
            title = "¿Restaurar valores originales?",
            message = "Se restablecerán los devengos, deducciones y presupuestos iniciales de la app. Podrás revertirlo después con Deshacer.",
            confirmLabel = "Restaurar",
            isDestructive = true,
            onConfirm = {
                viewModel.restoreOriginals()
                pendingMenuConfirmation = null
            },
            onDismiss = { pendingMenuConfirmation = null }
        )
    } else if (pendingMenuConfirmation == "sign_out") {
        ConfirmActionDialog(
            title = "¿Cerrar sesión?",
            message = "Solo se cerrará tu sesión si lo confirmas aquí. Tus datos continuarán guardados de forma segura en la nube.",
            confirmLabel = "Cerrar sesión",
            isDestructive = true,
            onConfirm = {
                pendingMenuConfirmation = null
                onSignOutRequested()
                signOut(
                    credentialManager = credentialManager,
                    scope = scope,
                    context = context,
                    onSignOutComplete = {}
                )
            },
            onDismiss = { pendingMenuConfirmation = null }
        )
    }

    val currentData = (uiState as? UiState.Success)?.data
    val activeTab = currentData?.activeTab ?: MainTab.SUELDO

    BackHandler(enabled = activeTab != MainTab.SUELDO) {
        viewModel.selectTab(MainTab.SUELDO)
    }

    if (showCustomizationSheet) {
        CustomizationSheet(
            customization = customization,
            repository = activeCustomizationRepo,
            onDismiss = { showCustomizationSheet = false },
            onFeedback = { message ->
                scope.launch {
                    snackbarHostState.currentSnackbarData?.dismiss()
                    snackbarHostState.showSnackbar(message)
                }
            }
        )
    }

    val chromeSurfaceColor = MaterialTheme.colorScheme.surface.copy(
        alpha = if (customization.backgroundMode == BackgroundMode.IMAGE) 0.90f else 0.96f
    )

    BoxWithConstraints(modifier = Modifier.fillMaxSize()) {
        val useRail = maxWidth >= 720.dp

        CustomizationBackgroundLayer(
            customization = customization,
            modifier = Modifier.fillMaxSize()
        )

        Scaffold(
            modifier = Modifier.fillMaxSize(),
            containerColor = Color.Transparent,
            snackbarHost = { SnackbarHost(hostState = snackbarHostState) },
            topBar = {
                Column {
                    TopAppBar(
                        colors = TopAppBarDefaults.topAppBarColors(
                            containerColor = chromeSurfaceColor,
                            titleContentColor = MaterialTheme.colorScheme.onSurface
                        ),
                        title = {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(10.dp)
                            ) {
                                AppBrandLogo(
                                    customization = customization,
                                    size = 36.dp
                                )
                                Column(modifier = Modifier.weight(1f, fill = false)) {
                                    Text(
                                        text = stringResource(R.string.brand_title),
                                        style = MaterialTheme.typography.titleMedium,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                    val subtitleText = if (currentData?.isSyncing == true) {
                                        "Sincronizando con la nube..."
                                    } else {
                                        userEmail ?: stringResource(R.string.brand_subtitle)
                                    }
                                    Text(
                                        text = subtitleText,
                                        style = MaterialTheme.typography.bodySmall,
                                        color = ext.textMuted,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                }
                            }
                        },
                        actions = {
                            if (currentData != null) {
                                IconButton(
                                    onClick = { viewModel.undo() },
                                    enabled = currentData.canUndo,
                                    modifier = Modifier.testTag("undo_button")
                                ) {
                                    Icon(
                                        imageVector = Icons.AutoMirrored.Filled.Undo,
                                        contentDescription = stringResource(R.string.action_undo),
                                        tint = if (currentData.canUndo) {
                                            MaterialTheme.colorScheme.primary
                                        } else {
                                            ext.textSubtle
                                        }
                                    )
                                }

                                Icon(
                                    imageVector = if (currentData.isSyncing) Icons.Filled.CloudSync else Icons.Filled.CloudDone,
                                    contentDescription = if (currentData.isSyncing) "Sincronizando" else "Guardado en la nube",
                                    tint = if (currentData.isSyncing) MaterialTheme.colorScheme.primary else ext.emerald,
                                    modifier = Modifier
                                        .padding(end = 4.dp)
                                        .size(20.dp)
                                )
                            }


                            Box {
                                IconButton(
                                    onClick = { menuExpanded = true },
                                    modifier = Modifier.testTag("toolbar_menu_button")
                                ) {
                                    Icon(
                                        imageVector = Icons.Filled.MoreVert,
                                        contentDescription = "Opciones de base y sesión"
                                    )
                                }

                                DropdownMenu(
                                    expanded = menuExpanded,
                                    onDismissRequest = { menuExpanded = false }
                                ) {
                                    DropdownMenuItem(
                                        text = { Text(stringResource(R.string.action_settings)) },
                                        leadingIcon = {
                                            Icon(Icons.Filled.Palette, contentDescription = null)
                                        },
                                        onClick = {
                                            menuExpanded = false
                                            showCustomizationSheet = true
                                        }
                                    )
                                    HorizontalDivider()
                                    DropdownMenuItem(
                                        text = { Text(stringResource(R.string.action_save_base)) },
                                        leadingIcon = {
                                            Icon(Icons.Filled.BookmarkAdd, contentDescription = null)
                                        },
                                        onClick = {
                                            menuExpanded = false
                                            viewModel.saveAsBase()
                                        }
                                    )
                                    DropdownMenuItem(
                                        text = { Text(stringResource(R.string.action_load_base)) },
                                        leadingIcon = {
                                            Icon(Icons.Filled.BookmarkAdded, contentDescription = null)
                                        },
                                        onClick = {
                                            menuExpanded = false
                                            pendingMenuConfirmation = "load_base"
                                        }
                                    )
                                    DropdownMenuItem(
                                        text = { Text(stringResource(R.string.action_restore_original)) },
                                        leadingIcon = {
                                            Icon(Icons.Filled.RestartAlt, contentDescription = null)
                                        },
                                        onClick = {
                                            menuExpanded = false
                                            pendingMenuConfirmation = "restore_originals"
                                        }
                                    )
                                    HorizontalDivider()
                                    DropdownMenuItem(
                                        text = {
                                            Text(
                                                text = stringResource(R.string.action_sign_out),
                                                color = ext.rose
                                            )
                                        },
                                        leadingIcon = {
                                            Icon(
                                                Icons.AutoMirrored.Filled.Logout,
                                                contentDescription = null,
                                                tint = ext.rose
                                            )
                                        },
                                        onClick = {
                                            menuExpanded = false
                                            pendingMenuConfirmation = "sign_out"
                                        }
                                    )
                                }
                            }
                        }
                    )
                    HorizontalDivider(color = ext.border)
                }
            },
            bottomBar = {
                if (!useRail) {
                    NavigationBar(
                        containerColor = chromeSurfaceColor,
                        windowInsets = WindowInsets.navigationBars
                    ) {
                        NavigationBarItem(
                            selected = activeTab == MainTab.SUELDO,
                            onClick = { viewModel.selectTab(MainTab.SUELDO) },
                            icon = {
                                Icon(
                                    imageVector = if (activeTab == MainTab.SUELDO) {
                                        Icons.Filled.AccountBalanceWallet
                                    } else {
                                        Icons.Outlined.AccountBalanceWallet
                                    },
                                    contentDescription = stringResource(R.string.tab_salary)
                                )
                            },
                            label = { Text(stringResource(R.string.tab_salary)) },
                            modifier = Modifier.testTag("nav_tab_sueldo")
                        )
                        NavigationBarItem(
                            selected = activeTab == MainTab.PRESUPUESTO,
                            onClick = { viewModel.selectTab(MainTab.PRESUPUESTO) },
                            icon = {
                                Icon(
                                    imageVector = if (activeTab == MainTab.PRESUPUESTO) {
                                        Icons.Filled.TableChart
                                    } else {
                                        Icons.Outlined.TableChart
                                    },
                                    contentDescription = stringResource(R.string.tab_budget)
                                )
                            },
                            label = { Text(stringResource(R.string.tab_budget)) },
                            modifier = Modifier.testTag("nav_tab_presupuesto")
                        )
                        NavigationBarItem(
                            selected = activeTab == MainTab.NOMINAS,
                            onClick = { viewModel.selectTab(MainTab.NOMINAS) },
                            icon = {
                                Icon(
                                    imageVector = if (activeTab == MainTab.NOMINAS) {
                                        Icons.Filled.ReceiptLong
                                    } else {
                                        Icons.Outlined.ReceiptLong
                                    },
                                    contentDescription = stringResource(R.string.tab_payslips)
                                )
                            },
                            label = { Text(stringResource(R.string.tab_payslips)) },
                            modifier = Modifier.testTag("nav_tab_nominas")
                        )
                    }
                }
            }
        ) { innerPadding ->
            Row(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(innerPadding)
            ) {
                if (useRail) {
                    NavigationRail(
                        containerColor = chromeSurfaceColor,
                        modifier = Modifier.fillMaxHeight()
                    ) {
                        Spacer(modifier = Modifier.height(12.dp))
                        NavigationRailItem(
                            selected = activeTab == MainTab.SUELDO,
                            onClick = { viewModel.selectTab(MainTab.SUELDO) },
                            icon = {
                                Icon(
                                    imageVector = if (activeTab == MainTab.SUELDO) {
                                        Icons.Filled.AccountBalanceWallet
                                    } else {
                                        Icons.Outlined.AccountBalanceWallet
                                    },
                                    contentDescription = stringResource(R.string.tab_salary)
                                )
                            },
                            label = { Text("Sueldo") },
                            modifier = Modifier.testTag("rail_tab_sueldo")
                        )
                        Spacer(modifier = Modifier.height(8.dp))
                        NavigationRailItem(
                            selected = activeTab == MainTab.PRESUPUESTO,
                            onClick = { viewModel.selectTab(MainTab.PRESUPUESTO) },
                            icon = {
                                Icon(
                                    imageVector = if (activeTab == MainTab.PRESUPUESTO) {
                                        Icons.Filled.TableChart
                                    } else {
                                        Icons.Outlined.TableChart
                                    },
                                    contentDescription = stringResource(R.string.tab_budget)
                                )
                            },
                            label = { Text("Presupuesto") },
                            modifier = Modifier.testTag("rail_tab_presupuesto")
                        )
                        Spacer(modifier = Modifier.height(8.dp))
                        NavigationRailItem(
                            selected = activeTab == MainTab.NOMINAS,
                            onClick = { viewModel.selectTab(MainTab.NOMINAS) },
                            icon = {
                                Icon(
                                    imageVector = if (activeTab == MainTab.NOMINAS) {
                                        Icons.Filled.ReceiptLong
                                    } else {
                                        Icons.Outlined.ReceiptLong
                                    },
                                    contentDescription = stringResource(R.string.tab_payslips)
                                )
                            },
                            label = { Text("Nóminas") },
                            modifier = Modifier.testTag("rail_tab_nominas")
                        )
                    }
                }

                Box(modifier = Modifier.weight(1f).fillMaxHeight()) {
                    when (val state = uiState) {
                        is UiState.Loading -> {
                            Column(
                                modifier = Modifier.fillMaxSize(),
                                verticalArrangement = Arrangement.Center,
                                horizontalAlignment = Alignment.CenterHorizontally
                            ) {
                                CircularProgressIndicator(color = MaterialTheme.colorScheme.primary)
                                Spacer(modifier = Modifier.height(12.dp))
                                Text(
                                    text = "Cargando tus finanzas...",
                                    style = MaterialTheme.typography.bodyMedium,
                                    color = ext.textMuted
                                )
                            }
                        }
                        is UiState.Error -> {
                            Column(
                                modifier = Modifier
                                    .fillMaxSize()
                                    .padding(24.dp),
                                verticalArrangement = Arrangement.Center,
                                horizontalAlignment = Alignment.CenterHorizontally
                            ) {
                                Surface(
                                    color = ext.roseBg,
                                    shape = MaterialTheme.shapes.medium,
                                    border = BorderStroke(1.dp, ext.rose.copy(alpha = 0.3f))
                                ) {
                                    Text(
                                        text = state.message,
                                        style = MaterialTheme.typography.bodyMedium,
                                        color = ext.rose,
                                        modifier = Modifier.padding(16.dp)
                                    )
                                }
                                Spacer(modifier = Modifier.height(16.dp))
                                Button(onClick = { viewModel.restoreOriginals() }) {
                                    Text("Cargar valores iniciales")
                                }
                            }
                        }
                        is UiState.Success -> {
                            when (state.data.activeTab) {
                                MainTab.SUELDO -> SalaryTab(uiData = state.data, viewModel = viewModel)
                                MainTab.PRESUPUESTO -> BudgetTab(uiData = state.data, viewModel = viewModel)
                                MainTab.NOMINAS -> PayslipsTab(
                                    payslipsUiData = payslipsUiData,
                                    payslipsViewModel = payslipsViewModel,
                                    onApplyIrpf = { rate ->
                                        viewModel.applyIrpfPercentage(rate)
                                    }
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}
