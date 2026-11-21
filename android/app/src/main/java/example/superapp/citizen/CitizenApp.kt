package example.superapp.citizen

import android.app.Application

class CitizenApp : Application() {
    override fun onCreate() {
        super.onCreate()
        Session.init(this)
        Api.token = Session.token()
    }
}
