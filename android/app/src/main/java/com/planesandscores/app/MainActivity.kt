package com.planesandscores.app

import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.text.InputType
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.WindowInsets
import android.view.inputmethod.EditorInfo
import android.widget.AdapterView
import android.widget.ArrayAdapter
import android.widget.Button
import android.widget.CheckBox
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.RadioButton
import android.widget.RadioGroup
import android.widget.ScrollView
import android.widget.SeekBar
import android.widget.Spinner
import android.widget.TextView
import android.widget.Toast
import org.json.JSONArray
import java.util.Locale
import java.util.concurrent.Executors

/** Settings screen: plain, large type on the board's cream page. Everything is saved on the device as you go. */
class MainActivity : Activity() {
    private lateinit var store: SettingsStore
    private val io = Executors.newSingleThreadExecutor()
    private val main = Handler(Looper.getMainLooper())
    private val relay = Relay { url -> RelayClient.getText(url) }

    private var cream = 0
    private var ink = 0
    private var red = 0
    private var soft = 0
    private var line = 0

    private lateinit var addressField: EditText
    private lateinit var findButton: Button
    private lateinit var statusText: TextView
    private lateinit var teamsLabel: TextView

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val demo = intent?.getStringExtra(PreviewActivity.EXTRA_DEMO)
        if (!demo.isNullOrBlank()) {
            // Test hook: opens the preview on a named sample, e.g. adb ... --es demo plane.
            startActivity(PreviewActivity.intent(this, demo))
            finish()
            return
        }
        store = SettingsStore(this)
        cream = resources.getColor(R.color.cream, theme)
        ink = resources.getColor(R.color.ink, theme)
        red = resources.getColor(R.color.red, theme)
        soft = resources.getColor(R.color.soft, theme)
        line = resources.getColor(R.color.line, theme)

        setContentView(buildScreen())
        refreshLocationStatus()
    }

    override fun onDestroy() {
        io.shutdownNow()
        main.removeCallbacksAndMessages(null)
        super.onDestroy()
    }

    // ---------- screen ----------

    private val sportLabels = mapOf(
        "cfb" to "College football", "nfl" to "NFL", "mlb" to "Baseball", "golf" to "Golf", "nba" to "NBA", "cbb" to "College basketball",
        "nhl" to "Hockey (NHL)", "mls" to "MLS soccer", "epl" to "Premier League", "ucl" to "Champions League", "nascar" to "NASCAR", "f1" to "Formula 1",
    )

    private fun dp(v: Int): Int = Math.round(v * resources.displayMetrics.density)

    private fun serif(style: Int = Typeface.NORMAL): Typeface = Typeface.create("serif", style)

    private fun textView(t: String, size: Float, color: Int, style: Int = Typeface.NORMAL): TextView =
        TextView(this).apply {
            text = t
            textSize = size
            setTextColor(color)
            typeface = serif(style)
            setLineSpacing(0f, 1.2f)
        }

    private fun row(top: Int = 0, bottom: Int = 0): LinearLayout.LayoutParams =
        LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
            topMargin = dp(top)
            bottomMargin = dp(bottom)
        }

    private fun largeButton(label: String, primary: Boolean = false, onClick: () -> Unit): Button =
        Button(this).apply {
            text = label
            isAllCaps = false
            textSize = 24f
            typeface = serif(Typeface.BOLD)
            setTextColor(if (primary) cream else ink)
            background = GradientDrawable().apply {
                cornerRadius = dp(12).toFloat()
                setColor(if (primary) red else cream)
                setStroke(dp(2), if (primary) red else line)
            }
            stateListAnimator = null
            minHeight = dp(64)
            setPadding(dp(20), dp(14), dp(20), dp(14))
            setOnClickListener { onClick() }
        }

    private fun section(title: String): TextView {
        val t = textView(title, 26f, ink, Typeface.BOLD)
        t.setPadding(0, dp(30), 0, dp(8))
        return t
    }

    private fun buildScreen(): View {
        val root = ScrollView(this).apply {
            isFillViewport = true
            clipToPadding = false
            setBackgroundColor(cream)
        }
        val column = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(24), dp(20), dp(24), dp(40))
        }
        root.addView(column)

        column.addView(textView("Skybox", 36f, ink, Typeface.BOLD))
        column.addView(textView("Screensaver settings", 22f, soft), row(top = 4))

        // ----- address -----
        column.addView(section("Home address"))
        addressField = EditText(this).apply {
            hint = "Street, town, and ZIP code"
            textSize = 22f
            typeface = serif()
            setTextColor(ink)
            setHintTextColor(soft)
            setSingleLine(true)
            inputType = InputType.TYPE_CLASS_TEXT or
                InputType.TYPE_TEXT_VARIATION_POSTAL_ADDRESS or
                InputType.TYPE_TEXT_FLAG_CAP_WORDS
            imeOptions = EditorInfo.IME_ACTION_DONE
            background = GradientDrawable().apply {
                cornerRadius = dp(10).toFloat()
                setColor(0xFFFBF7EE.toInt())
                setStroke(dp(2), line)
            }
            setPadding(dp(16), dp(14), dp(16), dp(14))
            // Keep the address out of autofill and out of saved instance state.
            importantForAutofill = View.IMPORTANT_FOR_AUTOFILL_NO
            isSaveEnabled = false
            setOnEditorActionListener { _, actionId, _ ->
                if (actionId == EditorInfo.IME_ACTION_DONE) {
                    lookupAddress()
                    true
                } else {
                    false
                }
            }
        }
        column.addView(addressField, row())
        findButton = largeButton("Find address") { lookupAddress() }
        column.addView(findButton, row(top = 12))
        statusText = textView("", 20f, soft)
        column.addView(statusText, row(top = 10))

        // ----- radius -----
        column.addView(section("Radius"))
        val radiusLabel = textView("", 22f, ink)
        column.addView(radiusLabel, row())
        val seek = SeekBar(this).apply {
            max = 38
            progress = store.radiusMi - 2
            progressTintList = ColorStateList.valueOf(red)
            thumbTintList = ColorStateList.valueOf(red)
        }
        fun showRadius() {
            radiusLabel.text = "Show planes within ${seek.progress + 2} miles"
        }
        showRadius()
        seek.setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
            override fun onProgressChanged(seekBar: SeekBar?, progress: Int, fromUser: Boolean) {
                if (fromUser) {
                    store.radiusMi = progress + 2
                    showRadius()
                }
            }

            override fun onStartTrackingTouch(seekBar: SeekBar?) {}
            override fun onStopTrackingTouch(seekBar: SeekBar?) {}
        })
        column.addView(seek, row(top = 4))

        // ----- sports -----
        column.addView(section("Sports"))
        val boxes = LinkedHashMap<String, CheckBox>()
        fun saveSports() {
            store.setSports(boxes.filterValues { it.isChecked }.keys)
        }
        for (sport in RelayRules.ALL_SPORTS) {
            val box = CheckBox(this).apply {
                text = sportLabels[sport] ?: sport
                textSize = 22f
                typeface = serif()
                setTextColor(ink)
                buttonTintList = ColorStateList.valueOf(red)
                minHeight = dp(52)
                isChecked = sport in store.sports()
                setOnCheckedChangeListener { _, _ -> saveSports() }
            }
            boxes[sport] = box
            column.addView(box)
        }

        // ----- favorite teams -----
        column.addView(section("Favorite teams"))
        teamsLabel = textView(teamsSummary(), 20f, soft)
        column.addView(teamsLabel, row(top = 2))
        column.addView(largeButton("Pick favorite teams") { showTeamsDialog() }, row(top = 10))

        // ----- news -----
        column.addView(section("News"))
        column.addView(textView("Off unless you choose a source. Headlines can be grim.", 20f, soft))
        val newsLabels = mapOf("top" to "Top stories (NPR)", "world" to "World (BBC)", "sports" to "Sports (ESPN)", "aviation" to "Aviation (AVweb)", "local" to "Local (Google News)")
        val newsBoxes = LinkedHashMap<String, CheckBox>()
        for (feed in RelayRules.NEWS.keys) {
            val box = CheckBox(this).apply {
                text = newsLabels[feed] ?: feed
                textSize = 22f
                typeface = serif()
                setTextColor(ink)
                buttonTintList = ColorStateList.valueOf(red)
                minHeight = dp(52)
                isChecked = feed in store.news()
                setOnCheckedChangeListener { _, _ -> store.setNews(newsBoxes.filterValues { it.isChecked }.keys) }
            }
            newsBoxes[feed] = box
            column.addView(box)
        }
        val town = EditText(this).apply {
            hint = "Town for local news"
            textSize = 22f
            typeface = serif()
            setTextColor(ink)
            setHintTextColor(soft)
            setSingleLine(true)
            setText(store.newsPlace)
            importantForAutofill = View.IMPORTANT_FOR_AUTOFILL_NO
            addTextChangedListener(object : android.text.TextWatcher {
                override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
                override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {}
                override fun afterTextChanged(s: android.text.Editable?) {
                    store.newsPlace = s.toString()
                }
            })
        }
        column.addView(town, row(top = 6))

        // ----- night hours -----
        column.addView(section("Night hours"))
        column.addView(textView("The board shows a dim clock during these hours.", 20f, soft))
        val nightRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        nightRow.addView(textView("From", 22f, ink))
        nightRow.addView(hourSpinner(store.nightStart) { store.nightStart = it }, row(top = 0).also {
            it.width = ViewGroup.LayoutParams.WRAP_CONTENT
            it.leftMargin = dp(10)
            it.rightMargin = dp(14)
        })
        nightRow.addView(textView("to", 22f, ink))
        nightRow.addView(hourSpinner(store.nightEnd) { store.nightEnd = it }, row(top = 0).also {
            it.width = ViewGroup.LayoutParams.WRAP_CONTENT
            it.leftMargin = dp(10)
        })
        column.addView(nightRow, row(top = 8))

        // ----- look -----
        column.addView(section("Look"))
        fun lookText() = if (store.design.isEmpty()) "The standard Newspaper look." else "Using a design you pasted."
        val lookLabel = textView(lookText(), 20f, soft)
        column.addView(lookLabel, row(top = 2))
        column.addView(largeButton("Paste a design code") {
            val clip = getSystemService(android.content.ClipboardManager::class.java)?.primaryClip
            val text = if (clip != null && clip.itemCount > 0) clip.getItemAt(0).coerceToText(this).toString() else ""
            val found = SettingsStore.findDesign(text)
            if (found == null) {
                Toast.makeText(this, "Copy a design code from the Skybox design page first.", Toast.LENGTH_LONG).show()
            } else {
                store.design = found
                lookLabel.text = lookText()
            }
        }, row(top = 10))
        column.addView(largeButton("Use the standard look") {
            store.design = ""
            lookLabel.text = lookText()
        }, row(top = 10))

        // ----- actions -----
        column.addView(largeButton("Preview the board", primary = true) {
            startActivity(PreviewActivity.intent(this))
        }, row(top = 34))
        column.addView(largeButton("Phone's screensaver setting") { openDreamSettings() }, row(top = 14))
        column.addView(
            textView(
                "Pick \"Skybox\" as the screensaver there. Some phone makers hide or remove the screensaver setting.",
                19f,
                soft,
            ),
            row(top = 12),
        )

        column.addView(
            textView(
                "Settings stay on this phone and are not backed up. Your address is used once to find coordinates, rounded to about a city block, and is never saved. No accounts, no tracking.",
                18f,
                soft,
            ),
            row(top = 28),
        )

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            root.setOnApplyWindowInsetsListener { v, insets ->
                val bars = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout())
                v.setPadding(0, bars.top, 0, bars.bottom)
                insets
            }
        }
        return root
    }

    private fun hourLabel(h: Int): String = when {
        h == 0 -> "12 am"
        h < 12 -> "$h am"
        h == 12 -> "12 pm"
        else -> "${h - 12} pm"
    }

    private fun hourSpinner(initial: Int, onPick: (Int) -> Unit): Spinner {
        val labels = (0..23).map { hourLabel(it) }
        return Spinner(this).apply {
            adapter = ArrayAdapter(
                this@MainActivity,
                android.R.layout.simple_spinner_dropdown_item,
                labels,
            ).also { it.setDropDownViewResource(android.R.layout.simple_spinner_dropdown_item) }
            setSelection(initial.coerceIn(0, 23))
            onItemSelectedListener = object : AdapterView.OnItemSelectedListener {
                override fun onItemSelected(parent: AdapterView<*>?, view: View?, position: Int, id: Long) {
                    onPick(position)
                }

                override fun onNothingSelected(parent: AdapterView<*>?) {}
            }
        }
    }

    // ---------- address ----------

    private fun setStatus(message: String) {
        statusText.text = message
    }

    private fun formatCoord(v: Double): String = String.format(Locale.US, "%.3f", v)

    private fun refreshLocationStatus() {
        if (store.hasLocation()) {
            val lat = store.lat() ?: 0.0
            val lon = store.lon() ?: 0.0
            setStatus("Location saved near ${formatCoord(lat)}, ${formatCoord(lon)}. The address itself is not kept.")
        } else {
            setStatus("No location yet. Enter your home address above.")
        }
    }

    private fun lookupAddress() {
        val q = addressField.text?.toString().orEmpty().trim()
        if (q.isEmpty()) {
            setStatus("Please enter an address.")
            return
        }
        findButton.isEnabled = false
        setStatus("Looking up the address…")
        io.execute {
            try {
                val json = relay.geocode(q)
                val lat = json.optDouble("lat", Double.NaN)
                val lon = json.optDouble("lon", Double.NaN)
                if (lat.isNaN() || lon.isNaN()) {
                    throw RelayError(502, "The address lookup sent an answer the app did not understand.")
                }
                store.setLocation(lat, lon)
                main.post {
                    if (isFinishing || isDestroyed) return@post
                    addressField.setText("") // the address is not kept
                    findButton.isEnabled = true
                    refreshLocationStatus()
                }
            } catch (e: RelayError) {
                main.post {
                    if (isFinishing || isDestroyed) return@post
                    findButton.isEnabled = true
                    setStatus(e.message ?: "Could not find that address.")
                }
            } catch (e: Exception) {
                main.post {
                    if (isFinishing || isDestroyed) return@post
                    findButton.isEnabled = true
                    setStatus("Something went wrong. Check the internet connection and try again.")
                }
            }
        }
    }

    // ---------- teams ----------

    private fun teamsSummary(): String {
        val teams = store.teams()
        if (teams.isEmpty()) return "None picked yet."
        return if (teams.size == 1) "First: ${teams.first()}" else "First: ${teams.first()}, plus ${teams.size - 1} more."
    }

    private fun showTeamsDialog() {
        val labels = sportLabels
        val selected = ArrayList(store.teams())
        val content = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(24), dp(8), dp(24), dp(8))
        }
        content.addView(textView("Pick up to 8 teams. The first one you pick comes first on the board.", 18f, soft))

        val radios = RadioGroup(this).apply { orientation = RadioGroup.HORIZONTAL }
        for ((index, sport) in RelayRules.TEAM_SPORTS.withIndex()) {
            radios.addView(RadioButton(this).apply {
                id = View.generateViewId()
                tag = sport
                text = labels[sport] ?: sport
                textSize = 18f
                setTextColor(ink)
                isChecked = index == 0
            })
        }
        val listBox = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        val scroll = ScrollView(this).apply { addView(listBox) }
        content.addView(android.widget.HorizontalScrollView(this).apply { addView(radios) }, row(top = 6))
        content.addView(scroll, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(340)).apply {
            topMargin = dp(8)
        })

        var wanted = "cfb"

        fun load(sport: String) {
            wanted = sport
            listBox.removeAllViews()
            listBox.addView(textView("Loading teams…", 20f, soft))
            io.execute {
                try {
                    val reply = relay.handle("GET", "/v1/teams", mapOf("sport" to sport))
                    if (reply.status != 200) {
                        throw RelayError(reply.status, reply.body.optString("error", "Could not load the team list."))
                    }
                    val arr = reply.body.optJSONArray("teams") ?: JSONArray()
                    val names = ArrayList<String>()
                    for (i in 0 until arr.length()) {
                        val name = arr.optString(i, "").trim()
                        if (name.isNotEmpty()) names.add(name)
                    }
                    main.post {
                        if (wanted != sport || isFinishing || isDestroyed) return@post
                        listBox.removeAllViews()
                        if (names.isEmpty()) {
                            listBox.addView(textView("No teams came back.", 18f, soft))
                            return@post
                        }
                        for (name in names) {
                            val box = CheckBox(this@MainActivity).apply {
                                text = name
                                textSize = 18f
                                setTextColor(ink)
                                isChecked = name in selected
                                setOnCheckedChangeListener { cb, checked ->
                                    if (checked) {
                                        if (name !in selected) {
                                            if (selected.size >= 8) {
                                                cb.isChecked = false
                                                Toast.makeText(this@MainActivity, "Up to 8 teams.", Toast.LENGTH_SHORT).show()
                                            } else {
                                                selected.add(name)
                                            }
                                        }
                                    } else {
                                        selected.remove(name)
                                    }
                                }
                            }
                            listBox.addView(box)
                        }
                    }
                } catch (e: Exception) {
                    val message = (e as? RelayError)?.message
                        ?: "Could not load the team list. Check the internet connection and try again."
                    main.post {
                        if (wanted != sport || isFinishing || isDestroyed) return@post
                        listBox.removeAllViews()
                        listBox.addView(textView(message, 18f, soft))
                    }
                }
            }
        }

        radios.setOnCheckedChangeListener { group, id ->
            val sport = group.findViewById<RadioButton>(id)?.tag as? String
            if (sport != null && sport != wanted) load(sport)
        }

        AlertDialog.Builder(this, android.R.style.Theme_Material_Light_Dialog_Alert)
            .setTitle("Favorite teams")
            .setView(content)
            .setPositiveButton("Done") { _, _ ->
                store.setTeams(selected)
                teamsLabel.text = teamsSummary()
            }
            .setNegativeButton("Cancel", null)
            .create()
            .also { it.show() }
        load("cfb")
    }

    // ---------- screensaver help ----------

    private fun openDreamSettings() {
        try {
            startActivity(Intent(Settings.ACTION_DREAM_SETTINGS))
        } catch (e: Exception) {
            try {
                startActivity(Intent(Settings.ACTION_SETTINGS))
            } catch (e2: Exception) {
                Toast.makeText(
                    this,
                    "This phone has no screensaver setting. Look for it under Display or Lock screen.",
                    Toast.LENGTH_LONG,
                ).show()
            }
        }
    }
}
