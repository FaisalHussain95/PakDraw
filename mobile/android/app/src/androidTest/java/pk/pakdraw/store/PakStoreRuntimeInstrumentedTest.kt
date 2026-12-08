package pk.pakdraw.store

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.assertSame
import org.junit.Test
import org.junit.runner.RunWith

/** Review M3: every caller gets the same repository and the same single executor. */
@RunWith(AndroidJUnit4::class)
class PakStoreRuntimeInstrumentedTest {

  @Test
  fun oneRepositoryAndOneExecutorPerProcess() {
    val ctx = InstrumentationRegistry.getInstrumentation().targetContext
    val a = PakStoreRuntime.get(ctx)
    val b = PakStoreRuntime.get(ctx.applicationContext)
    assertSame(a, b)
    assertSame(a.repository, b.repository)
    assertSame(a.executor, b.executor)
    // Let the launch sweep finish before other tests touch the store directory.
    a.executor.submit {}.get()
    val thread = a.executor.submit<Thread> { Thread.currentThread() }.get()
    assertSame(thread, b.executor.submit<Thread> { Thread.currentThread() }.get())
  }
}
