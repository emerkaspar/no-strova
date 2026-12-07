package app.web.nostrova.twa;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.ContentResolver;
import android.content.Context;
import android.media.AudioAttributes;
import android.net.Uri;
import android.os.Build;

/**
 * Mostra as notificações do site com um som por tipo de aviso. O tipo vem da tag da notificação, que é o id determinístico
 * "uid_tipo_referencia" (ver idNotificacao em packages/domain/src/notificacoes.js).
 *
 * No Android 8+ o som pertence à categoria (canal) e não muda depois de criada: ao trocar um som, troque também o id do
 * canal (sufixo _v1).
 */
public class DelegationService extends
        com.google.androidbrowserhelper.trusted.DelegationService {

    private static final class Categoria {
        final String id;
        final String nome;
        final int som;
        final String[] tipos;

        Categoria(String id, String nome, int som, String... tipos) {
            this.id = id;
            this.nome = nome;
            this.som = som;
            this.tipos = tipos;
        }
    }

    private static final Categoria TREINO_DO_DIA = new Categoria("treino_dia_v1", "Treino do dia", R.raw.som_largada, "treinoHoje", "semanaIa");
    private static final Categoria TREINO_PENDENTE = new Categoria("treino_pendente_v1", "Treino ainda pendente", R.raw.som_apito, "treinoOntem");
    private static final Categoria ENVIO = new Categoria("envio_v1", "Envio de treinos", R.raw.som_catraca, "treinosAEnviar", "envioFalhou");
    private static final Categoria SAUDE = new Categoria("saude_v1", "Sono e sobrecarga", R.raw.som_batimento, "sonoCarga");
    private static final Categoria CONQUISTAS = new Categoria("conquistas_v1", "Recordes e metas", R.raw.som_podio, "recorde", "conquista");
    private static final Categoria GERAL = new Categoria("geral_v1", "Outros avisos", R.raw.som_campainha);

    private static final Categoria[] POR_TIPO = {TREINO_DO_DIA, TREINO_PENDENTE, ENVIO, SAUDE, CONQUISTAS};

    private static Categoria categoriaDa(String tag) {
        // o aviso de treino das 18h tem o mesmo tipo do da manhã; a referência termina em "-tarde"
        if (tag.contains("_treinoHoje_") && tag.endsWith("-tarde")) return TREINO_PENDENTE;
        for (Categoria categoria : POR_TIPO) {
            for (String tipo : categoria.tipos) {
                if (tag.contains("_" + tipo + "_")) return categoria;
            }
        }
        return GERAL;
    }

    private Uri uriDoSom(int som) {
        return Uri.parse(ContentResolver.SCHEME_ANDROID_RESOURCE + "://" + getPackageName() + "/" + som);
    }

    @Override
    @SuppressWarnings("deprecation")
    public boolean onNotifyNotificationWithChannel(String platformTag, int platformId, Notification notification, String channelName) {
        NotificationManager gerente = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N && !gerente.areNotificationsEnabled()) return false;

        Categoria categoria = categoriaDa(platformTag);
        Notification.Builder construtor = Notification.Builder.recoverBuilder(this, notification);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel canal = new NotificationChannel(categoria.id, categoria.nome, NotificationManager.IMPORTANCE_HIGH);
            canal.setSound(uriDoSom(categoria.som), new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_NOTIFICATION)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build());
            gerente.createNotificationChannel(canal); // não altera o canal que já existe (nem o que o usuário ajustou)
            construtor.setChannelId(categoria.id);
        } else {
            construtor.setSound(uriDoSom(categoria.som));
        }
        gerente.notify(platformTag, platformId, construtor.build());
        return true;
    }
}
