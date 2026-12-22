import type { Context } from '@deepseek-ai/cordis';
import { restoreDefaultHomepage } from '../../plugin-host/ui/homepageControl';
import { registerFrontendShortcut } from '../../plugin-host/ui/shortcutActions';

const homepageIcon = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAFeElEQVR4nMVXaWxVRRT+Zu76lm4oNJoAWoGAiBExIgoJCsS0CopYlhowwR8mIqZCVBKjFRoSo7JFSfxhFDBWoa1oEMFgQgUCSNxiLCI0VKoJNBS6vfUuM+bM60b7ynsgymluet89M+c7yzdnZhj6SkUFx+rVovtnUembeSEjl7ejHVcjechD1O0Qp6tXtQ+GwdIpRi3eWApfzAXwoAT0q0LvBfAA7IfGdzZ8XF7dH4v1/TCi9O1bLdv6kOvWdCkFpOf8G+xeJ3QTjHEIL1mXTCSXNlW/1NiNyYAKDqwWo8vWF0mmfctN61Y/EXUZAwfUcy1ESAmh2SFDOMlGJv2Zp6pWnCZsVlq6QzsWjBqG27qPW8GpfjLqMDAT/4FISEezQqZIxg65RsGse2MhV5Vg1ML1T2qBcLWX6HQZY0a2BjlnoD9fiOydkNLV7RzDj0dKGz5bUcMBScmeB+FLMNZLygyiaRyRmIPWzniPM1kJYRAWYUIyNvLpinzDzT3BuF4ohSdpRKb5Ukq0RRKYMakIQ/NC+ProSTiej5BtZpENKRnXmRRes2t0jNWlazMpoWfjv8YZPF/A9QRemDcFry2Zrr7Puud3rNlah3MXI8gNWnB9P6MtwiTs1BpnTGYG54gnXeXAe+WPYu6029ERS6KlLYo5D4zDXaNvRtmaHfjjrxbcmBdU4y4rXZg8i8BhaBoicQdD80N4f+UcBf7nuTY8/uonmLniI+w8eBwjhuWh6vX5eGhiEdo6E9A13qfLDS480wAydL49ipGF+aitXITZ94/Fqb8vYPHaGpw4cx6ccyzftBs1dfXKie1vLMDCGRNw9kKn4ksmXvPBFKwr8pb2GOZPvwNfrC1LOXGgHsUvb0NTcxtyQ7Zif8DSsWzTLqzcvEfN3fB8CdY9V4yE40EIobgzaIBIB84AX0g0t3RgacndyiDV9IPdP6Jy6/4e0G7G0/iCcADbvvkFSdfHK2XT8MwjkzAkN4BlG78CZwwh21DtMGMGWBd4yDKxcXmJAifZ90MDyt/dDdsyYOqaGtMtZJecGVYQxpa9P+GtTw8pPXGlds0i3HlbIRKul7YcPF3yqU+EAgaWPDwRbZE4ko6nosgJWmoCRUK2+j4k5AQtQ/pNaW8824op44dj/C3D4Lg+0lVC7/+Bmoxl6jh9thXPvvMlOuNJbFn1hCIjAVDcZIdK0p1RAiS+pJyQqu4km2qPqGD2fH8SoQA1KZkdB3whUJBjY9eRExiSE0DA6q2fAhcCeSG7x2FKLZE1bKf2sG4Yx/WwZc/Pirw0J53oab9SmoVEOGDCNnuHcMYRTTqYOmEkNpfPVlEZGldtuXLbftR8V3/JnkCO5YcDPQ5dcR8QlM4+zKVUUxsuLAijICeA+sZm7D12Sr0/NnWc0vXnWaa9geMKhQCSrqdSv27HYTxVWa3eac1fjejZAzO1BSuGq/+0KkwMyQ2mdLxXn/XWjCwcoAJQhESoC+0xBUDnACqN7wuVYnqnZdZfT/Oyc0DKQV0mklGEk8cNV02FAG66IUf1Bds01F7AL6Mf1AnCZIDOjIRkrjmggDRP1zRc7Iir/l8yeQyK7xujlqHr+Tj8WxOOHm+C63n4/MBxFE8ePUB/8NczCAettC2YMXgKm45Fo8o2VGlGYIHnxn1yqmeQWvOpVBaEbfhkSKZqTKSLJV2VIWow6fTRhKuWcd8sSMDTjYDmu/HtDVUvlukAkxDra8G1hV1d5ZL660QoxtAaSVwSAZHOMlLGDT29PmDqA6OnCVxjEKgl7KyP5QP2kVSwWesvcyyvuK4XE07gdE2iD47jzJCeU6fbYYObQY1Or9fiIVtkk2wThgKnqxnU1axLruvlNI0TJP/H9fwfkt7oaaxKwa4AAAAASUVORK5CYII=';

export function registerHomepageShortcuts(ctx: Context) {
  ctx.effect(() => registerFrontendShortcut(ctx, {
    pluginId: 'mono.content',
    pluginName: '页面容器',
    serviceId: 'mono.content.homepage',
    method: 'restoreDefaultHomepage',
    contract: {
      shortcut: {
        id: 'restore-default-homepage',
        labelKey: 'shortcuts.restoreDefaultHomepage',
        label: 'Switch to Default Homepage',
        icon: 'home',
        iconUrl: homepageIcon,
      },
    },
    invoke: () => restoreDefaultHomepage(),
  }));
}
