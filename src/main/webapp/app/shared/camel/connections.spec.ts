import { Connections } from './connections';

describe('Connections', () => {
  it.each([
    ['activemq', 'ActiveMQ'],
    ['queue', 'ActiveMQ'],
    ['queue-async', 'ActiveMQ'],
    ['rabbitmq', 'RabbitMQ'],
    ['rabbitmqenrich', 'RabbitMQ'],
  ])('lets a %s Step choose from the %s Connections', (componentType, connectionType) => {
    expect(new Connections().getConnectionType(componentType)).toBe(connectionType);
  });
});
