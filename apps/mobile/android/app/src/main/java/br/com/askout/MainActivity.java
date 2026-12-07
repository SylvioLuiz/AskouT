package br.com.askout;

import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Plugins do próprio app (antes do super, que monta a ponte com o WebView).
        registerPlugin(ArrivalProgressPlugin.class);
        registerPlugin(ShareInPlugin.class);
        // Widgets da tela inicial: sessão para o widget e "busque de novo" quando o app vai para o segundo plano.
        registerPlugin(br.com.askout.widgets.WidgetsPlugin.class);
        super.onCreate(savedInstanceState);
        // Android 15+ desenha o app atrás da barra de navegação (de ponta a ponta) e, com os 3 botões, põe um véu
        // translúcido por cima: a barra ficava de outra cor, uma faixa estranha embaixo da caixa de mensagem.
        // Sem o véu, a barra mostra o fundo do próprio app; a cor dos ícones vem do tema do app (SystemBars, em main.ts).
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            getWindow().setNavigationBarContrastEnforced(false);
            getWindow().setStatusBarContrastEnforced(false);
        }
        // Canais de aviso, um por som (o servidor escolhe o canal conforme o som que a pessoa escolheu no app).
        NotificationSounds.ensureChannels(this);
        // Aberto por "Compartilhar" de outro app: guarda os arquivos para a tela "Enviar para…".
        if (savedInstanceState == null) ShareInPlugin.receive(this, getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        // Compartilhamento novo com o app já aberto (launchMode singleTask).
        ShareInPlugin.receive(this, intent);
    }
}
